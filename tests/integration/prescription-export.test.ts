import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { issuedPrescriptions, prescriptionTemplates } from '../../src/lib/server/db/schema';
import {
	currentTemplate,
	exportPrescription,
	issuedForPatient,
	issuedPdf,
	NEEDS_ADDRESS,
	samplePdf,
	saveTemplate,
	TemplateError,
	templateImage
} from '../../src/lib/server/prescriptionExport';
import type { PrescriptionInput } from '../../src/lib/server/prescriptions';
import { updateProfile } from '../../src/lib/server/profile';
import { createPatient, updatePatient } from '../../src/lib/server/records';
import { createTestDoctor, deleteTestDoctor } from '../../src/lib/server/users';
import { whitePng } from '../support/png';
import { createAdmin, createDoctor, createEncounter, openTestDb, patientInput, truncateAll } from './helpers';

const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

const TODAY = '2026-12-22';
const ADDRESS = 'Rua Fictícia, 1, Centro, Rio de Janeiro - RJ';
/** A patient with an address: the law asks for it on the prescription, so FeFa needs it to export. */
const withAddress = (overrides: Parameters<typeof patientInput>[0] = {}) => patientInput({ address: ADDRESS, ...overrides });
const AREAS = {
	medications: { x: 0.1, y: 0.25, w: 0.8, h: 0.55 },
	patient: { x: 0.1, y: 0.15, w: 0.8, h: 0.05 },
	date: { x: 0.1, y: 0.85, w: 0.3, h: 0.04 }
};
const template = (overrides: Partial<Parameters<typeof saveTemplate>[2]> = {}) => ({
	image: whitePng(420, 595),
	paper: 'A5',
	fontSize: 12,
	areas: AREAS,
	...overrides
});

const prescribe = (...items: { name: string; other?: string }[]): PrescriptionInput => ({
	current: [],
	added: items.map((i) => ({
		itemId: null,
		remove: false,
		fields: {
			medicationName: i.name,
			medicationId: null,
			dosage: '1 comprimido ao dia',
			endsOn: null,
			fromOtherDoctor: i.other !== undefined,
			otherDoctorName: i.other ?? null
		}
	}))
});

/** A doctor with a template and a patient whose one encounter started two medications. */
async function setup() {
	const doctor = await createDoctor(db);
	await saveTemplate(db, doctor.id, template());
	const patient = await createPatient(db, doctor.id, withAddress({ name: 'Paciente Fictício' }));
	const encounter = await createEncounter(
		db,
		doctor.id,
		patient.id,
		{ occurredOn: '2026-12-01', note: 'Consulta fictícia' },
		prescribe({ name: 'Losartana 50 mg' }, { name: 'Levotiroxina 50 mcg', other: 'Dr. Fulano' })
	);
	return { doctor, patient, encounter: encounter! };
}

async function exported(...args: Parameters<typeof exportPrescription>) {
	const result = await exportPrescription(...args);
	if (!result || 'exportError' in result) throw new Error(`export failed: ${JSON.stringify(result)}`);
	return result;
}

describe('templates', () => {
	it('saves a new version each time and keeps the earlier ones', async () => {
		const doctor = await createDoctor(db);
		const first = await saveTemplate(db, doctor.id, template());
		const second = await saveTemplate(db, doctor.id, template({ image: null, fontSize: 10 }));
		expect([first.version, second.version]).toEqual([1, 2]);
		const current = await currentTemplate(db, doctor.id);
		expect(current).toMatchObject({ id: second.id, version: 2, fontSize: 10, imageWidth: 420, paper: 'A5' });
		// The image of version 1 was kept for version 2 and is still there for version 1
		expect((await templateImage(db, doctor.id, first.id))?.imageType).toBe('image/png');
		expect((await templateImage(db, doctor.id, second.id))?.image.byteLength).toBe(whitePng(420, 595).byteLength);
	});

	it('refuses a file that is not a PNG or JPEG, whatever it is called', async () => {
		const doctor = await createDoctor(db);
		await expect(saveTemplate(db, doctor.id, template({ image: new TextEncoder().encode('%PDF-1.7') }))).rejects.toThrow(TemplateError);
	});

	it('needs an image the first time and a medication area always', async () => {
		const doctor = await createDoctor(db);
		await expect(saveTemplate(db, doctor.id, template({ image: null }))).rejects.toThrow('imagem');
		await expect(saveTemplate(db, doctor.id, template({ areas: { ...AREAS, medications: null } }))).rejects.toThrow('área dos medicamentos');
		await expect(saveTemplate(db, doctor.id, template({ areas: { ...AREAS, medications: { x: 0.8, y: 0.8, w: 0.5, h: 0.5 } } }))).rejects.toThrow(
			TemplateError
		);
	});

	it('refuses a medication area too small for the chosen letter size', async () => {
		const doctor = await createDoctor(db);
		const small = { ...AREAS, medications: { x: 0.1, y: 0.25, w: 0.8, h: 0.08 } };
		await expect(saveTemplate(db, doctor.id, template({ areas: small, fontSize: 20 }))).rejects.toThrow('pequena');
		await expect(saveTemplate(db, doctor.id, template({ areas: small, fontSize: 8 }))).resolves.toMatchObject({ version: 1 });
	});

	it('makes a sample PDF from the saved template without saving anything', async () => {
		const doctor = await createDoctor(db);
		expect(await samplePdf(db, doctor.id, TODAY)).toBeNull();
		await saveTemplate(db, doctor.id, template());
		const sample = await samplePdf(db, doctor.id, TODAY);
		expect(sample?.pages).toBe(1);
		expect(await db.$count(issuedPrescriptions)).toBe(0);
	});
});

describe('exporting a prescription', () => {
	it('saves the PDF and hands back the same file while nothing changed', async () => {
		const { doctor, patient, encounter } = await setup();
		const first = await exported(db, doctor.id, patient.id, { encounterId: encounter.id, includeOtherDoctors: false, today: TODAY });
		expect(first.reused).toBe(false);
		const again = await exported(db, doctor.id, patient.id, { encounterId: encounter.id, includeOtherDoctors: false, today: TODAY });
		expect(again).toEqual({ id: first.id, reused: true });
		expect(await db.$count(issuedPrescriptions)).toBe(1);

		const stored = await issuedPdf(db, doctor.id, patient.id, first.id);
		const pdf = await PDFDocument.load(stored!.pdf);
		expect(pdf.getPageCount()).toBe(1);
		expect(stored!.prescribedOn).toBe('2026-12-01');
	});

	it('makes a new PDF when the options, the template or the patient change', async () => {
		const { doctor, patient, encounter } = await setup();
		const base = { encounterId: encounter.id, includeOtherDoctors: false, today: TODAY };
		const first = await exported(db, doctor.id, patient.id, base);
		const withOthers = await exported(db, doctor.id, patient.id, { ...base, includeOtherDoctors: true });
		expect(withOthers.id).not.toBe(first.id);

		await saveTemplate(db, doctor.id, template({ image: null, fontSize: 11 }));
		const newTemplate = await exported(db, doctor.id, patient.id, base);
		expect(newTemplate.reused).toBe(false);

		await updatePatient(db, doctor.id, patient.id, withAddress({ name: 'Paciente Fictício Renomeado' }));
		const renamed = await exported(db, doctor.id, patient.id, base);
		expect(renamed.reused).toBe(false);

		const list = await issuedForPatient(db, doctor.id, patient.id);
		expect(list).toHaveLength(4);
		expect(list.filter((i) => i.includesOtherDoctors)).toHaveLength(1);
	});

	it('exports the current prescription dated today', async () => {
		const { doctor, patient } = await setup();
		const current = await exported(db, doctor.id, patient.id, { encounterId: null, includeOtherDoctors: false, today: TODAY });
		const [row] = await db.select().from(issuedPrescriptions).where(eq(issuedPrescriptions.id, current.id));
		expect(row).toMatchObject({ encounterId: null, prescribedOn: TODAY });
		expect((row.content as { items: unknown[]; otherDoctorItems: unknown[] }).items).toHaveLength(1);
		expect((row.content as { otherDoctorItems: unknown[] }).otherDoctorItems).toHaveLength(0);
	});

	it('explains when there are no medications to print', async () => {
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, withAddress());
		const encounter = await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-12-01', note: 'x' }, prescribe({ name: 'Só de outro', other: 'Dr. X' }));
		expect(await exportPrescription(db, doctor.id, patient.id, { encounterId: encounter!.id, includeOtherDoctors: false, today: TODAY })).toEqual({
			exportError: expect.stringContaining('Não há medicamentos')
		});
	});

	it('exports without a template in the default layout, kept and reused like any other', async () => {
		const doctor = await createDoctor(db, { name: 'Dra. Sem Modelo' });
		const patient = await createPatient(db, doctor.id, withAddress({ name: 'Paciente Fictício' }));
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-12-01', note: 'x' }, prescribe({ name: 'Losartana 50 mg' }));
		const base = { encounterId: null, includeOtherDoctors: false, today: TODAY };

		const first = await exported(db, doctor.id, patient.id, base);
		expect(first.reused).toBe(false);
		const [row] = await db.select().from(issuedPrescriptions).where(eq(issuedPrescriptions.id, first.id));
		expect(row.templateId).toBeNull();
		expect(row.content).toMatchObject({ doctorName: 'Dra. Sem Modelo', patientName: 'Paciente Fictício' });
		const doc = await PDFDocument.load((await issuedPdf(db, doctor.id, patient.id, first.id))!.pdf);
		expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28);

		// Unchanged: the same stored file
		expect(await exported(db, doctor.id, patient.id, base)).toEqual({ id: first.id, reused: true });

		// Once the doctor saves a template, the next export uses it and is a new PDF
		await saveTemplate(db, doctor.id, template());
		const withTemplate = await exported(db, doctor.id, patient.id, base);
		expect(withTemplate.reused).toBe(false);
		const [templated] = await db.select().from(issuedPrescriptions).where(eq(issuedPrescriptions.id, withTemplate.id));
		expect(templated.templateId).not.toBeNull();
		expect(templated.content).not.toHaveProperty('doctorName');
		expect(await issuedForPatient(db, doctor.id, patient.id)).toHaveLength(2);
	});
});

describe('data the law asks for on the prescription', () => {
	it('refuses to export while the patient has no address, and stores nothing', async () => {
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, patientInput({ address: null }));
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-12-01', note: 'x' }, prescribe({ name: 'Losartana 50 mg' }));
		const base = { encounterId: null, includeOtherDoctors: false, today: TODAY };
		expect(await exportPrescription(db, doctor.id, patient.id, base)).toEqual({ exportError: NEEDS_ADDRESS, needsAddress: true });
		await updatePatient(db, doctor.id, patient.id, patientInput({ address: '   ' }));
		expect(await exportPrescription(db, doctor.id, patient.id, base)).toMatchObject({ needsAddress: true });
		expect(await db.$count(issuedPrescriptions)).toBe(0);

		await updatePatient(db, doctor.id, patient.id, patientInput({ address: ADDRESS }));
		expect(await exported(db, doctor.id, patient.id, base)).toMatchObject({ reused: false });
	});

	it('prints the patient’s address always, and the doctor’s CRM, office and phone only without a template', async () => {
		const doctor = await createDoctor(db, { name: 'Dra. Sem Modelo' });
		await updateProfile(db, doctor.id, doctor.id, { crmNumber: '123456', crmUf: 'RJ', officeAddress: 'Rua do Consultório, 10', phone: '2134567890' });
		const patient = await createPatient(db, doctor.id, withAddress({ name: 'Paciente Fictício', cpf: '52998224725' }));
		await createEncounter(db, doctor.id, patient.id, { occurredOn: '2026-12-01', note: 'x' }, prescribe({ name: 'Losartana 50 mg' }));
		const base = { encounterId: null, includeOtherDoctors: false, today: TODAY };

		const first = await exported(db, doctor.id, patient.id, base);
		const [row] = await db.select().from(issuedPrescriptions).where(eq(issuedPrescriptions.id, first.id));
		expect(row.content).toMatchObject({
			doctorName: 'Dra. Sem Modelo',
			doctorDetails: ['CRM-RJ 123456', 'Rua do Consultório, 10', 'Tel. (21) 3456-7890'],
			patientName: 'Paciente Fictício',
			patientAddress: ADDRESS,
			patientCpf: '529.982.247-25'
		});

		// A change in the doctor's data makes a new PDF; the stored one stays as it was
		await updateProfile(db, doctor.id, doctor.id, { crmNumber: '123456', crmUf: 'RJ', officeAddress: 'Avenida Nova, 20', phone: null });
		const moved = await exported(db, doctor.id, patient.id, base);
		expect(moved.reused).toBe(false);
		const [kept] = await db.select().from(issuedPrescriptions).where(eq(issuedPrescriptions.id, first.id));
		expect((kept.content as { doctorDetails: string[] }).doctorDetails).toContain('Rua do Consultório, 10');

		// So does a change in the patient's address
		await updatePatient(db, doctor.id, patient.id, withAddress({ name: 'Paciente Fictício', cpf: '52998224725', address: 'Rua Mudada, 5' }));
		expect((await exported(db, doctor.id, patient.id, base)).reused).toBe(false);

		// With a template, the receituário has the doctor's data; the patient's address is still printed
		await saveTemplate(db, doctor.id, template());
		const templated = await exported(db, doctor.id, patient.id, base);
		const [withTemplate] = await db.select().from(issuedPrescriptions).where(eq(issuedPrescriptions.id, templated.id));
		expect(withTemplate.content).not.toHaveProperty('doctorDetails');
		expect(withTemplate.content).toMatchObject({ patientAddress: 'Rua Mudada, 5' });
	});
});

describe('isolation between doctors', () => {
	it('never shows or uses another doctor’s template, patient, encounter or PDF', async () => {
		const a = await setup();
		const b = await createDoctor(db);
		await saveTemplate(db, b.id, template());
		const bPatient = await createPatient(db, b.id, withAddress({ name: 'Outro Paciente' }));
		const issued = await exported(db, a.doctor.id, a.patient.id, { encounterId: a.encounter.id, includeOtherDoctors: false, today: TODAY });
		const aTemplate = await currentTemplate(db, a.doctor.id);

		expect(await templateImage(db, b.id, aTemplate!.id)).toBeNull();
		expect(await issuedPdf(db, b.id, a.patient.id, issued.id)).toBeNull();
		expect(await issuedPdf(db, b.id, bPatient.id, issued.id)).toBeNull();
		expect(await issuedForPatient(db, b.id, a.patient.id)).toEqual([]);
		// B cannot export A's patient, nor A's encounter through B's own patient
		expect(await exportPrescription(db, b.id, a.patient.id, { encounterId: null, includeOtherDoctors: false, today: TODAY })).toBeNull();
		expect(await exportPrescription(db, b.id, bPatient.id, { encounterId: a.encounter.id, includeOtherDoctors: false, today: TODAY })).toBeNull();
		expect(await db.$count(issuedPrescriptions, eq(issuedPrescriptions.doctorId, b.id))).toBe(0);
	});

	it('the database refuses an issued prescription that mixes doctors', async () => {
		const a = await setup();
		const b = await createDoctor(db);
		const bTemplate = await saveTemplate(db, b.id, template());
		const issued = await exported(db, a.doctor.id, a.patient.id, { encounterId: null, includeOtherDoctors: false, today: TODAY });
		await expect(
			db.execute(sql`insert into issued_prescriptions (doctor_id, patient_id, template_id, prescribed_on, includes_other_doctors, content, content_hash, pdf, pdf_bytes, pages, created_by)
				select doctor_id, patient_id, ${bTemplate.id}, prescribed_on, false, content, 'other', pdf, pdf_bytes, pages, created_by from issued_prescriptions where id = ${issued.id}`)
		).rejects.toThrow();
	});
});

/** The database's own refusal, which drizzle wraps in a "Failed query" error. */
async function refusal(statement: PromiseLike<unknown>) {
	try {
		await statement;
	} catch (e) {
		return String((e as { cause?: { message?: string } }).cause?.message ?? e);
	}
	return 'no error';
}

describe('records that never change', () => {
	it('refuses to change or delete a template or an issued prescription of a real doctor', async () => {
		const { doctor, patient } = await setup();
		const issued = await exported(db, doctor.id, patient.id, { encounterId: null, includeOtherDoctors: false, today: TODAY });
		expect(await refusal(db.update(issuedPrescriptions).set({ pages: 9 }).where(eq(issuedPrescriptions.id, issued.id)))).toMatch(/never changes/);
		expect(await refusal(db.update(prescriptionTemplates).set({ fontSize: 9 }).where(eq(prescriptionTemplates.doctorId, doctor.id)))).toMatch(/never changes/);
		expect(await refusal(db.delete(issuedPrescriptions).where(eq(issuedPrescriptions.id, issued.id)))).toMatch(/never deletes/);
		expect(await refusal(db.delete(prescriptionTemplates).where(eq(prescriptionTemplates.doctorId, doctor.id)))).toMatch(/never deletes/);
	});

	it('deleting a test doctor deletes their templates and issued prescriptions too', async () => {
		const admin = await createAdmin(db);
		const testDoctor = await createTestDoctor(db, admin.id, 'Médico de teste');
		await saveTemplate(db, testDoctor.id, template());
		const patient = await createPatient(db, testDoctor.id, withAddress());
		await createEncounter(db, testDoctor.id, patient.id, { occurredOn: '2026-12-01', note: 'x' }, prescribe({ name: 'Dipirona 500 mg' }));
		await exported(db, testDoctor.id, patient.id, { encounterId: null, includeOtherDoctors: false, today: TODAY });

		expect(await deleteTestDoctor(db, testDoctor.id)).toBe(true);
		expect(await db.$count(prescriptionTemplates)).toBe(0);
		expect(await db.$count(issuedPrescriptions)).toBe(0);
	});
});
