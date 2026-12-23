import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { auditEvents, medications, prescriptionItems } from '../../src/lib/server/db/schema';
import { changesAt, currentPrescription, prescriptionAfter } from '../../src/lib/prescription';
import {
	loadTimeline,
	searchMedications,
	type ItemFields,
	type PrescriptionInput
} from '../../src/lib/server/prescriptions';
import {
	createEncounter as createEncounterOrRefusal,
	isDeletionBlocked,
	isPrescriptionRefusal,
	softDeleteEncounter,
	updateEncounter
} from '../../src/lib/server/records';
import { createPatient } from '../../src/lib/server/records';
import { createDoctor, createEncounter, openTestDb, patientInput, truncateAll } from './helpers';

const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

const fields = (medicationName: string, extra: Partial<ItemFields> = {}): ItemFields => ({
	medicationName,
	medicationId: null,
	dosage: '1 comprimido pela manhã',
	endsOn: null,
	fromOtherDoctor: false,
	otherDoctorName: null,
	...extra
});

const add = (...names: string[]): PrescriptionInput => ({
	current: [],
	added: names.map((n) => ({ itemId: null, remove: false, fields: fields(n) }))
});

const names = (items: { medicationName: string }[]) => items.map((i) => i.medicationName).sort();

async function setup() {
	const doctor = await createDoctor(db);
	const patient = await createPatient(db, doctor.id, patientInput());
	return { doctor, patient };
}

async function itemByName(doctorId: string, patientId: string, name: string) {
	const timeline = await loadTimeline(db, doctorId, patientId);
	const found = timeline.items.find((i) => i.medicationName === name);
	if (!found) throw new Error(`no item ${name}`);
	return found;
}

describe('prescription through encounters', () => {
	it('records what the patient takes after each encounter', async () => {
		const { doctor, patient } = await setup();
		const first = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'Primeira' }, {
			current: [],
			added: [
				{ itemId: null, remove: false, fields: fields('Medicamento A') },
				{ itemId: null, remove: false, fields: fields('Medicamento B', { fromOtherDoctor: true, otherDoctorName: 'Dr. Outro' }) }
			]
		});
		const a = await itemByName(doctor.id, patient.id, 'Medicamento A');
		const b = await itemByName(doctor.id, patient.id, 'Medicamento B');
		expect(b).toMatchObject({ fromOtherDoctor: true, otherDoctorName: 'Dr. Outro' });

		// After the second encounter the patient stopped A and B and started C
		const second = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-03-05', note: '' }, {
			current: [
				{ itemId: a.id, action: 'stop', replacement: null },
				{ itemId: b.id, action: 'stop', replacement: null }
			],
			added: [{ itemId: null, remove: false, fields: fields('Medicamento C') }]
		});

		const timeline = await loadTimeline(db, doctor.id, patient.id);
		expect(names(prescriptionAfter(timeline, first!.id))).toEqual(['Medicamento A', 'Medicamento B']);
		expect(names(prescriptionAfter(timeline, second!.id))).toEqual(['Medicamento C']);
		expect(names(currentPrescription(timeline, '2026-12-01'))).toEqual(['Medicamento C']);
		const changes = changesAt(timeline, second!.id);
		expect(names(changes.stopped)).toEqual(['Medicamento A', 'Medicamento B']);
		expect(names(changes.started)).toEqual(['Medicamento C']);
	});

	it('changes a dose by stopping the item and starting a linked one', async () => {
		const { doctor, patient } = await setup();
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Losartana potássica 50 mg, comprimido'));
		const l50 = await itemByName(doctor.id, patient.id, 'Losartana potássica 50 mg, comprimido');
		const second = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-02-10', note: 'x' }, {
			current: [{ itemId: l50.id, action: 'change', replacement: fields('Losartana 100 mg', { dosage: '1 comprimido à noite' }) }],
			added: []
		});
		const timeline = await loadTimeline(db, doctor.id, patient.id);
		const changed = changesAt(timeline, second!.id).changed;
		expect(changed.map((c) => [c.from.medicationName, c.to.medicationName])).toEqual([
			['Losartana potássica 50 mg, comprimido', 'Losartana 100 mg']
		]);
		expect(changed[0].to.replacesId).toBe(l50.id);
	});

	it('uses the shared catalog name when the doctor picks or types it', async () => {
		const { doctor, patient } = await setup();
		const [catalog] = await searchMedications(db, doctor.id, 'losartana');
		expect(catalog.name).toBe('Losartana potássica 50 mg, comprimido');
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'x' }, {
			current: [],
			added: [
				{ itemId: null, remove: false, fields: fields(catalog.name, { medicationId: catalog.id }) },
				{ itemId: null, remove: false, fields: fields('  DIPIRONA 500 MG, COMPRIMIDO ') }
			]
		});
		const items = await db.select().from(prescriptionItems);
		const dipirona = items.find((i) => i.medicationName.startsWith('Dipirona'))!;
		expect(dipirona.medicationName).toBe('Dipirona 500 mg, comprimido');
		const [row] = await db.select().from(medications).where(eq(medications.id, dipirona.medicationId!));
		expect(row.doctorId).toBeNull();
		// No new medication was registered for the doctor
		expect(await db.select().from(medications).where(eq(medications.doctorId, doctor.id))).toHaveLength(0);
	});

	it("registers a new medication for the doctor and suggests it to that doctor only", async () => {
		const { doctor, patient } = await setup();
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Remédio Fictício 10 mg'));
		const own = await db.select().from(medications).where(eq(medications.doctorId, doctor.id));
		expect(own.map((m) => m.name)).toEqual(['Remédio Fictício 10 mg']);
		expect((await searchMedications(db, doctor.id, 'fictício')).map((m) => m.name)).toEqual(['Remédio Fictício 10 mg']);
	});

	it('corrects an item in place and keeps the earlier version', async () => {
		const { doctor, patient } = await setup();
		const encounter = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Medicamento A'));
		const a = await itemByName(doctor.id, patient.id, 'Medicamento A');
		const result = await updateEncounter(db, doctor.id, patient.id, encounter!.id, { occurredOn: '2026-01-10', note: 'x' }, undefined, {
			current: [],
			added: [{ itemId: a.id, remove: false, fields: fields('Medicamento A', { dosage: '2 comprimidos' }) }]
		});
		expect(isPrescriptionRefusal(result)).toBe(false);
		const [saved] = await db.select().from(prescriptionItems).where(eq(prescriptionItems.id, a.id));
		expect(saved.dosage).toBe('2 comprimidos');
		const audit = await db
			.select()
			.from(auditEvents)
			.where(and(eq(auditEvents.entityId, a.id), eq(auditEvents.action, 'update')));
		expect(audit[0].before).toMatchObject({ dosage: '1 comprimido pela manhã' });
	});

	it('edits an earlier encounter and the change carries forward', async () => {
		const { doctor, patient } = await setup();
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Medicamento A'));
		const a = await itemByName(doctor.id, patient.id, 'Medicamento A');
		const second = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-02-10', note: 'x' }, {
			current: [{ itemId: a.id, action: 'stop', replacement: null }],
			added: []
		});
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-03-10', note: 'x' });
		// The doctor realises A was kept in the second encounter
		await updateEncounter(db, doctor.id, patient.id, second!.id, { occurredOn: '2026-02-10', note: 'x' }, undefined, {
			current: [{ itemId: a.id, action: 'keep', replacement: null }],
			added: []
		});
		const timeline = await loadTimeline(db, doctor.id, patient.id);
		expect(names(currentPrescription(timeline, '2026-12-01'))).toEqual(['Medicamento A']);
	});

	it('refuses to change at an earlier encounter what a later encounter already changed', async () => {
		const { doctor, patient } = await setup();
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Medicamento A'));
		const a = await itemByName(doctor.id, patient.id, 'Medicamento A');
		const second = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-02-10', note: 'x' });
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-03-10', note: 'x' }, {
			current: [{ itemId: a.id, action: 'stop', replacement: null }],
			added: []
		});
		const result = await updateEncounter(db, doctor.id, patient.id, second!.id, { occurredOn: '2026-02-10', note: 'novo texto' }, undefined, {
			current: [{ itemId: a.id, action: 'stop', replacement: null }],
			added: []
		});
		expect(isPrescriptionRefusal(result) && result.prescriptionError).toContain('10/03/2026');
		// Nothing was saved, the note included
		const timeline = await loadTimeline(db, doctor.id, patient.id);
		expect(timeline.items.find((i) => i.id === a.id)?.stoppedEncounterId).not.toBe(second!.id);
	});

	it('refuses a date change that puts a stop before its start', async () => {
		const { doctor, patient } = await setup();
		const first = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Medicamento A'));
		const a = await itemByName(doctor.id, patient.id, 'Medicamento A');
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-02-10', note: 'x' }, {
			current: [{ itemId: a.id, action: 'stop', replacement: null }],
			added: []
		});
		const result = await updateEncounter(db, doctor.id, patient.id, first!.id, { occurredOn: '2026-03-01', note: 'x' });
		expect(isPrescriptionRefusal(result)).toBe(true);
	});
});

describe('deleting an encounter', () => {
	it('undoes what it changed in the prescription and keeps the rows', async () => {
		const { doctor, patient } = await setup();
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Medicamento A', 'Losartana 50 mg'));
		const a = await itemByName(doctor.id, patient.id, 'Medicamento A');
		const l50 = await itemByName(doctor.id, patient.id, 'Losartana 50 mg');
		const second = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-02-10', note: 'x' }, {
			current: [
				{ itemId: a.id, action: 'stop', replacement: null },
				{ itemId: l50.id, action: 'change', replacement: fields('Losartana 100 mg') }
			],
			added: [{ itemId: null, remove: false, fields: fields('Medicamento C') }]
		});

		expect(await softDeleteEncounter(db, doctor.id, patient.id, second!.id)).toBe(true);
		const timeline = await loadTimeline(db, doctor.id, patient.id);
		expect(names(currentPrescription(timeline, '2026-12-01'))).toEqual(['Losartana 50 mg', 'Medicamento A']);
		// Soft delete only: the rows are still there
		const hidden = await db.select().from(prescriptionItems).where(sql`${prescriptionItems.deletedAt} is not null`);
		expect(names(hidden)).toEqual(['Losartana 100 mg', 'Medicamento C']);
	});

	it('is refused while a later encounter changed a medication it started', async () => {
		const { doctor, patient } = await setup();
		const first = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Medicamento A'));
		const a = await itemByName(doctor.id, patient.id, 'Medicamento A');
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-02-10', note: 'x' }, {
			current: [{ itemId: a.id, action: 'stop', replacement: null }],
			added: []
		});
		const result = await softDeleteEncounter(db, doctor.id, patient.id, first!.id);
		expect(isDeletionBlocked(result) && result.blockedBy).toEqual([{ medicationName: 'Medicamento A', occurredOn: '2026-02-10' }]);
	});
});

describe('isolation between doctors', () => {
	it("never shows, uses or changes another doctor's prescription or medications", async () => {
		const owner = await setup();
		const other = await setup();
		const encounter = await createEncounter(db, owner.doctor.id, owner.patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Remédio Secreto 5 mg'));
		const item = await itemByName(owner.doctor.id, owner.patient.id, 'Remédio Secreto 5 mg');
		const [secret] = await db.select().from(medications).where(eq(medications.doctorId, owner.doctor.id));

		// The other doctor sees nothing of it
		expect(await loadTimeline(db, other.doctor.id, owner.patient.id)).toEqual({ encounters: [], items: [] });
		expect(await searchMedications(db, other.doctor.id, 'secreto')).toEqual([]);

		// Picking the owner's medication by id on their own patient does not link to it
		await createEncounter(db, other.doctor.id, other.patient.id, { occurredOn: '2026-01-11', note: 'x' }, {
			current: [],
			added: [{ itemId: null, remove: false, fields: fields('Remédio Secreto 5 mg', { medicationId: secret.id }) }]
		});
		const [otherItem] = await db
			.select()
			.from(prescriptionItems)
			.where(eq(prescriptionItems.doctorId, other.doctor.id));
		expect(otherItem.medicationId).not.toBe(secret.id);
		const [otherMedication] = await db.select().from(medications).where(eq(medications.id, otherItem.medicationId!));
		expect(otherMedication.doctorId).toBe(other.doctor.id);

		// Writing through the other doctor's account reaches nothing
		expect(
			await createEncounterOrRefusal(db, other.doctor.id, owner.patient.id, { occurredOn: '2026-02-01', note: 'x' }, add('Invasor'))
		).toBeNull();
		expect(
			await updateEncounter(db, other.doctor.id, owner.patient.id, encounter!.id, { occurredOn: '2026-01-10', note: 'x' }, undefined, {
				current: [],
				added: [{ itemId: item.id, remove: true, fields: fields('') }]
			})
		).toBeNull();
		expect(await softDeleteEncounter(db, other.doctor.id, owner.patient.id, encounter!.id)).toBe(false);

		// Using an item id of the owner from the other doctor's own encounter is refused
		const otherEncounter = (await loadTimeline(db, other.doctor.id, other.patient.id)).encounters[0];
		const refused = await updateEncounter(db, other.doctor.id, other.patient.id, otherEncounter.id, { occurredOn: '2026-01-11', note: 'x' }, undefined, {
			current: [{ itemId: item.id, action: 'stop', replacement: null }],
			added: []
		});
		expect(isPrescriptionRefusal(refused)).toBe(true);

		// The owner's prescription is untouched
		const [unchanged] = await db.select().from(prescriptionItems).where(eq(prescriptionItems.id, item.id));
		expect(unchanged).toMatchObject({ deletedAt: null, stoppedEncounterId: null, medicationName: 'Remédio Secreto 5 mg' });
	});

	it("the database itself refuses rows that mix two doctors' data", async () => {
		const owner = await setup();
		const other = await setup();
		const encounter = await createEncounter(db, owner.doctor.id, owner.patient.id, { occurredOn: '2026-01-10', note: 'x' }, add('Remédio Secreto 5 mg'));
		const [secret] = await db.select().from(medications).where(eq(medications.doctorId, owner.doctor.id));
		const otherEncounter = await createEncounter(db, other.doctor.id, other.patient.id, { occurredOn: '2026-01-10', note: 'x' });

		const base = {
			medicationName: 'X',
			createdBy: other.doctor.id,
			updatedBy: other.doctor.id
		};
		// Another doctor's patient
		await expect(
			db.insert(prescriptionItems).values({ ...base, doctorId: other.doctor.id, patientId: owner.patient.id, startedEncounterId: encounter!.id })
		).rejects.toThrow();
		// Another doctor's encounter on one's own patient
		await expect(
			db.insert(prescriptionItems).values({ ...base, doctorId: other.doctor.id, patientId: other.patient.id, startedEncounterId: encounter!.id })
		).rejects.toThrow();
		// Another doctor's registered medication
		await expect(
			db.insert(prescriptionItems).values({
				...base,
				doctorId: other.doctor.id,
				patientId: other.patient.id,
				startedEncounterId: otherEncounter!.id,
				medicationId: secret.id
			})
		).rejects.toThrow();
		// An encounter on another doctor's patient
		await expect(
			db.execute(
				sql`insert into encounters (doctor_id, patient_id, occurred_on, note, created_by, updated_by)
				    values (${other.doctor.id}, ${owner.patient.id}, '2026-01-01', 'x', ${other.doctor.id}, ${other.doctor.id})`
			)
		).rejects.toThrow();
		// The shared catalog is still usable by everyone
		const [catalog] = await db.select().from(medications).where(isNull(medications.doctorId)).limit(1);
		await expect(
			db.insert(prescriptionItems).values({
				...base,
				doctorId: other.doctor.id,
				patientId: other.patient.id,
				startedEncounterId: otherEncounter!.id,
				medicationId: catalog.id
			})
		).resolves.toBeDefined();
	});
});

describe('prescription changes (entries from "Alterar prescrição")', () => {
	it('are saved with no note, stay prescription changes when edited, and count for the prescription', async () => {
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, patientInput());
		const change = (await createEncounter(
			db,
			doctor.id,
			patient.id,
			{ occurredOn: '2026-03-01', note: 'ignorado', kind: 'prescription_change' },
			add('Medicamento A')
		))!;
		expect(change).toMatchObject({ kind: 'prescription_change', note: '' });

		const timeline = await loadTimeline(db, doctor.id, patient.id);
		expect(currentPrescription(timeline, '2026-03-02').map((i) => i.medicationName)).toEqual(['Medicamento A']);
		expect(timeline.encounters[0].kind).toBe('prescription_change');

		// A note sent with an edit is dropped: the entry never becomes a consultation
		const [item] = currentPrescription(timeline, '2026-03-02');
		const updated = await updateEncounter(db, doctor.id, patient.id, change.id, { occurredOn: '2026-03-02', note: 'texto' }, undefined, {
			current: [],
			added: [{ itemId: item.id, remove: false, fields: fields('Medicamento A') }]
		});
		expect(updated).toMatchObject({ kind: 'prescription_change', note: '', occurredOn: '2026-03-02' });

		// Ordinary consultations keep their kind
		const visit = (await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-03-05', note: 'Consulta' }))!;
		expect(visit.kind).toBe('consultation');
	});

	it('the database refuses a prescription change with a note or an unknown kind', async () => {
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, patientInput());
		const change = (await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-03-01', note: '', kind: 'prescription_change' }, add('Medicamento A')))!;
		await expect(db.execute(sql`update encounters set note = 'x' where id = ${change.id}`)).rejects.toThrow();
		await expect(db.execute(sql`update encounters set kind = 'outra' where id = ${change.id}`)).rejects.toThrow();
	});
});
