import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditEvents } from '../../src/lib/server/db/schema';
import {
	createPatient,
	findPossibleDuplicates,
	getEncounter,
	getPatient,
	isConflict,
	listEncounterChanges,
	listEncounters,
	listPatients,
	softDeleteEncounter,
	softDeletePatient,
	updateEncounter,
	updatePatient
} from '../../src/lib/server/records';
import { createDoctor, createEncounter, openTestDb, patientInput, truncateAll } from './helpers';

const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

describe('patients', () => {
	it('creates, lists and reads a patient', async () => {
		const doctor = await createDoctor(db);
		const created = await createPatient(db, doctor.id, patientInput({ name: '  João da Silva ', cpf: '529.982.247-25' }));
		expect(created.name).toBe('João da Silva');
		expect(created.cpf).toBe('52998224725');

		const list = await listPatients(db, doctor.id);
		expect(list.total).toBe(1);
		expect(list.items[0]).toMatchObject({ id: created.id, name: 'João da Silva', lastEncounterOn: null });
		// The list identifies the patient by name, age and notes; CPF and phones are not sent
		expect(list.items[0]).not.toHaveProperty('cpf');
		expect(list.items[0]).not.toHaveProperty('phones');
		expect(await getPatient(db, doctor.id, created.id)).toMatchObject({ birthDate: '1980-05-17' });
	});

	it('searches by name ignoring accents and case, by CPF and by phone digits', async () => {
		const doctor = await createDoctor(db);
		await createPatient(db, doctor.id, patientInput({ name: 'Joana Araújo', cpf: '52998224725', phones: ['(21) 98888-1234'] }));
		await createPatient(db, doctor.id, patientInput({ name: 'Pedro Lima', phones: [] }));

		expect((await listPatients(db, doctor.id, { query: 'araujo' })).items.map((p) => p.name)).toEqual(['Joana Araújo']);
		expect((await listPatients(db, doctor.id, { query: 'JOANA' })).total).toBe(1);
		expect((await listPatients(db, doctor.id, { query: '529.982' })).items.map((p) => p.name)).toEqual(['Joana Araújo']);
		expect((await listPatients(db, doctor.id, { query: '98888-1234' })).items.map((p) => p.name)).toEqual(['Joana Araújo']);
		expect((await listPatients(db, doctor.id, { query: '100%' })).total).toBe(0);
	});

	it('sends only the start of long notes to the list', async () => {
		const doctor = await createDoctor(db);
		await createPatient(db, doctor.id, patientInput({ name: 'Nota Longa', note: 'Alergia a dipirona. ' + 'x'.repeat(1000) }));
		await createPatient(db, doctor.id, patientInput({ name: 'Sem Nota', note: '' }));
		const { items } = await listPatients(db, doctor.id, { query: 'nota longa' });
		expect(items[0].notePreview?.startsWith('Alergia a dipirona.')).toBe(true);
		expect(items[0].notePreview!.length).toBeLessThanOrEqual(240);
		expect((await listPatients(db, doctor.id, { query: 'sem nota' })).items[0].notePreview).toBeNull();
	});

	it('paginates the list', async () => {
		const doctor = await createDoctor(db);
		for (let i = 0; i < 5; i++) await createPatient(db, doctor.id, patientInput({ name: `Paciente ${i}` }));
		const page1 = await listPatients(db, doctor.id, { pageSize: 2, page: 1 });
		const page3 = await listPatients(db, doctor.id, { pageSize: 2, page: 3 });
		expect(page1.total).toBe(5);
		expect(page1.items).toHaveLength(2);
		expect(page3.items).toHaveLength(1);
	});

	it('warns about possible duplicates by normalized name or CPF, excluding the record itself', async () => {
		const doctor = await createDoctor(db);
		const first = await createPatient(db, doctor.id, patientInput({ name: 'Maria José', cpf: '52998224725' }));
		expect(await findPossibleDuplicates(db, doctor.id, { name: 'maria jose', cpf: null })).toHaveLength(1);
		expect(await findPossibleDuplicates(db, doctor.id, { name: 'Outra Pessoa', cpf: '529.982.247-25' })).toHaveLength(1);
		expect(await findPossibleDuplicates(db, doctor.id, { name: 'Maria José', cpf: null }, first.id)).toHaveLength(0);
	});

	it('updates with an audit snapshot and detects a stale edit', async () => {
		const doctor = await createDoctor(db);
		const created = await createPatient(db, doctor.id, patientInput());
		const updated = await updatePatient(db, doctor.id, created.id, patientInput({ name: 'Nome Novo' }), created.updatedAt.toISOString());
		expect(isConflict(updated)).toBe(false);
		expect(updated).toMatchObject({ name: 'Nome Novo' });

		const stale = await updatePatient(db, doctor.id, created.id, patientInput({ name: 'Outro' }), created.updatedAt.toISOString());
		expect(isConflict(stale)).toBe(true);
		expect((await getPatient(db, doctor.id, created.id))?.name).toBe('Nome Novo');

		const events = await db.select().from(auditEvents).where(eq(auditEvents.entityId, created.id));
		expect(events.map((e) => e.action).sort()).toEqual(['create', 'update']);
		expect(events.find((e) => e.action === 'update')?.before).toMatchObject({ name: 'Paciente Fictício' });
	});

	it('soft delete hides the patient and their encounters but keeps the rows', async () => {
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, patientInput());
		const encounter = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-01-10', note: 'Consulta fictícia' });
		expect(await softDeletePatient(db, doctor.id, patient.id)).toBe(true);
		expect(await getPatient(db, doctor.id, patient.id)).toBeNull();
		expect((await listPatients(db, doctor.id)).total).toBe(0);
		expect(await getEncounter(db, doctor.id, patient.id, encounter!.id)).toBeNull();
		expect(await softDeletePatient(db, doctor.id, patient.id)).toBe(false);
	});
});

describe('doctor ownership', () => {
	it("never shows or changes another doctor's records", async () => {
		const owner = await createDoctor(db);
		const other = await createDoctor(db);
		const patient = await createPatient(db, owner.id, patientInput());
		const encounter = await createEncounter(db, owner.id, patient.id, { occurredOn: '2026-02-01', note: 'Nota fictícia' });

		expect((await listPatients(db, other.id)).total).toBe(0);
		expect(await getPatient(db, other.id, patient.id)).toBeNull();
		expect(await updatePatient(db, other.id, patient.id, patientInput({ name: 'Invasor' }))).toBeNull();
		expect(await softDeletePatient(db, other.id, patient.id)).toBe(false);
		expect(await listEncounters(db, other.id, patient.id)).toBeNull();
		expect(await getEncounter(db, other.id, patient.id, encounter!.id)).toBeNull();
		expect(await createEncounter(db, other.id, patient.id, { occurredOn: '2026-02-02', note: 'x' })).toBeNull();
		expect(await updateEncounter(db, other.id, patient.id, encounter!.id, { occurredOn: '2026-02-01', note: 'x' })).toBeNull();
		expect(await softDeleteEncounter(db, other.id, patient.id, encounter!.id)).toBe(false);
		expect(await findPossibleDuplicates(db, other.id, { name: patient.name, cpf: null })).toHaveLength(0);

		expect((await getPatient(db, owner.id, patient.id))?.name).toBe('Paciente Fictício');
		expect((await getEncounter(db, owner.id, patient.id, encounter!.id))?.note).toBe('Nota fictícia');
	});

	it('treats ids that are not uuids as missing', async () => {
		const doctor = await createDoctor(db);
		expect(await getPatient(db, doctor.id, 'abc')).toBeNull();
		expect(await softDeletePatient(db, doctor.id, "1' or '1'='1")).toBe(false);
	});

	it('does not reach an encounter through another patient of the same doctor', async () => {
		const doctor = await createDoctor(db);
		const a = await createPatient(db, doctor.id, patientInput({ name: 'A' }));
		const b = await createPatient(db, doctor.id, patientInput({ name: 'B' }));
		const encounter = await createEncounter(db, doctor.id, a.id, { occurredOn: '2026-03-01', note: 'Nota' });
		expect(await getEncounter(db, doctor.id, b.id, encounter!.id)).toBeNull();
	});
});

describe('encounters', () => {
	it('lists newest first by default and oldest first on request', async () => {
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, patientInput());
		for (const day of ['2026-01-05', '2026-03-05', '2026-02-05']) {
			await createEncounter(db, doctor.id, patient.id, { occurredOn: day, note: `Consulta ${day}` });
		}
		const newest = await listEncounters(db, doctor.id, patient.id);
		expect(newest?.items.map((e) => e.occurredOn)).toEqual(['2026-03-05', '2026-02-05', '2026-01-05']);
		const oldest = await listEncounters(db, doctor.id, patient.id, { order: 'asc' });
		expect(oldest?.items.map((e) => e.occurredOn)).toEqual(['2026-01-05', '2026-02-05', '2026-03-05']);
		expect((await listPatients(db, doctor.id)).items[0].lastEncounterOn).toBe('2026-03-05');
	});

	it('keeps every earlier version in the change history', async () => {
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, patientInput());
		const encounter = (await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-04-01', note: 'Versão 1' }))!;

		const v2 = await updateEncounter(db, doctor.id, patient.id, encounter.id, { occurredOn: '2026-04-01', note: 'Versão 2' }, encounter.updatedAt.toISOString());
		expect(isConflict(v2)).toBe(false);
		// Saving without changes adds nothing to the history
		await updateEncounter(db, doctor.id, patient.id, encounter.id, { occurredOn: '2026-04-01', note: 'Versão 2' });
		await updateEncounter(db, doctor.id, patient.id, encounter.id, { occurredOn: '2026-04-02', note: 'Versão 3' });

		const changes = await listEncounterChanges(db, doctor.id, patient.id, encounter.id);
		expect(changes?.map((c) => c.action)).toEqual(['update', 'update', 'create']);
		expect(changes?.map((c) => (c.before as { note?: string } | null)?.note ?? null)).toEqual(['Versão 2', 'Versão 1', null]);
		expect(changes?.[0].actorName).toBe(doctor.name);
	});

	it('rejects an edit based on an older version', async () => {
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, patientInput());
		const encounter = (await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-04-01', note: 'Original' }))!;
		await updateEncounter(db, doctor.id, patient.id, encounter.id, { occurredOn: '2026-04-01', note: 'Aba 1' }, encounter.updatedAt.toISOString());
		const stale = await updateEncounter(db, doctor.id, patient.id, encounter.id, { occurredOn: '2026-04-01', note: 'Aba 2' }, encounter.updatedAt.toISOString());
		expect(isConflict(stale)).toBe(true);
		expect((await getEncounter(db, doctor.id, patient.id, encounter.id))?.note).toBe('Aba 1');
	});

	it('soft deletes an encounter', async () => {
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, patientInput());
		const encounter = (await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-04-01', note: 'Nota' }))!;
		expect(await softDeleteEncounter(db, doctor.id, patient.id, encounter.id)).toBe(true);
		expect((await listEncounters(db, doctor.id, patient.id))?.total).toBe(0);
		expect(await getEncounter(db, doctor.id, patient.id, encounter.id)).toBeNull();
	});
});
