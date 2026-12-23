// Practice setup and data import (Alex, 2026-12-23): a new doctor starts in setup, an admin imports
// an existing practice's records, then starts the practice for good. Real PostgreSQL, fake people.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { auditEvents, encounters, importBatches, medications, patients, prescriptionItems, users } from '../../src/lib/server/db/schema';
import { findActiveUser, findActiveUserByEmail, findDoctor } from '../../src/lib/server/auth/accounts';
import { hashPassword } from '../../src/lib/server/auth/password';
import { signInWithPassword } from '../../src/lib/server/auth/password-login';
import { commitImport, filesSha256, previewImport, type ImportPreview } from '../../src/lib/server/dataImport';
import { loadTimeline } from '../../src/lib/server/prescriptions';
import { listPatients } from '../../src/lib/server/records';
import { createDoctor as createDoctorAccount, createTestDoctor, deleteTestDoctor, startPractice } from '../../src/lib/server/users';
import { currentPrescription } from '../../src/lib/prescription';
import { createAdmin, createDoctor, openTestDb, truncateAll } from './helpers';

const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

const TODAY = '2026-12-23';
const csv = (name: string, content: string) => ({ name, bytes: new TextEncoder().encode(content) });

const PATIENTS = csv(
	'pacientes.csv',
	[
		'codigo;nome;data_nascimento;cpf;telefones;endereco',
		'10;Ana Fictícia;17/05/1980;529.982.247-25;(21) 99999-0000;Rua Fictícia, 1',
		'11;Ana F. Repetida;;52998224725;;',
		'12;Bruno Fictício;;;;'
	].join('\n')
);
const ENCOUNTERS = csv(
	'consultas.csv',
	['codigo_paciente;data;texto', '10;10/02/2024;Primeira consulta', '10;18/05/2024;Retorno', '12;01/03/2024;Consulta do Bruno'].join('\n')
);
const MEDICATIONS = csv(
	'medicacoes.csv',
	[
		'codigo_paciente;medicamento;posologia;data_inicio;data_suspensao;outro_medico',
		'10;Losartana potássica 50 mg, comprimido;1 pela manhã;10/02/2024;;',
		// Starts on a day with no consultation, stops at the second one
		'10;Remédio Antigo Inventado 5 mg;2x ao dia;01/01/2024;18/05/2024;Dr. Fictício Externo'
	].join('\n')
);
const FILES = [PATIENTS, ENCOUNTERS, MEDICATIONS];

async function newDoctorInSetup() {
	const admin = await createAdmin(db);
	const doctor = await createDoctorAccount(db, admin.id, { name: 'Dra. Nova Fictícia', email: 'nova@exemplo.com' });
	if ('emailTaken' in doctor) throw new Error('unexpected');
	return { admin, doctor };
}

async function importOk(adminId: string, doctorId: string, files = FILES) {
	const result = await commitImport(db, adminId, doctorId, files, filesSha256(files), TODAY);
	if (!('batch' in result)) throw new Error(`import failed: ${JSON.stringify(result)}`);
	return result.batch;
}

describe('practice setup', () => {
	it('a new doctor starts in setup and cannot sign in, by Google, password or an old session, until the practice is started', async () => {
		const { admin, doctor } = await newDoctorInSetup();
		await db.update(users).set({ passwordHash: await hashPassword('uma frase de teste comprida') }).where(eq(users.id, doctor.id));
		expect(doctor.startedAt).toBeNull();
		expect(await findActiveUser(db, doctor.id)).toBeNull();
		expect(await findActiveUserByEmail(db, 'nova@exemplo.com')).toEqual({ id: doctor.id, started: false });
		expect(await signInWithPassword(db, 'nova@exemplo.com', 'uma frase de teste comprida', '203.0.113.9')).toEqual({ kind: 'setup' });
		// A wrong password still says only that it is wrong
		expect((await signInWithPassword(db, 'nova@exemplo.com', 'outra frase errada aqui', '203.0.113.9')).kind).toBe('invalid');

		expect(await startPractice(db, admin.id, doctor.id)).toBe(true);
		expect((await findActiveUser(db, doctor.id))?.started).toBe(true);
		expect(await findActiveUserByEmail(db, 'nova@exemplo.com')).toEqual({ id: doctor.id, started: true });
		expect((await signInWithPassword(db, 'nova@exemplo.com', 'uma frase de teste comprida', '203.0.113.9')).kind).toBe('ok');
		const history = await db.select().from(auditEvents).where(and(eq(auditEvents.entityId, doctor.id), eq(auditEvents.action, 'start')));
		expect(history).toHaveLength(1);
	});

	it('starting is for good: a second start is refused, and the database refuses to undo it', async () => {
		const { admin, doctor } = await newDoctorInSetup();
		await startPractice(db, admin.id, doctor.id);
		expect(await startPractice(db, admin.id, doctor.id)).toBe(false);
		await expect(db.update(users).set({ startedAt: null }).where(eq(users.id, doctor.id))).rejects.toThrow();
		await expect(db.update(users).set({ startedAt: new Date(0) }).where(eq(users.id, doctor.id))).rejects.toThrow();
	});

	it('admins and accounts that existed before always count as started', async () => {
		const admin = await createAdmin(db);
		const older = await createDoctor(db);
		expect((await findActiveUser(db, admin.id))?.started).toBe(true);
		expect((await findActiveUser(db, older.id))?.started).toBe(true);
		expect(await startPractice(db, admin.id, admin.id)).toBe(false);
		await expect(db.update(users).set({ startedAt: null }).where(eq(users.id, admin.id))).rejects.toThrow();
	});

	it('a test doctor also starts in setup; "Ver como" finds it, marked as not started', async () => {
		const admin = await createAdmin(db);
		const test = await createTestDoctor(db, admin.id, 'Teste Importação');
		expect((await findDoctor(db, test.id))?.started).toBe(false);
		await startPractice(db, admin.id, test.id);
		expect((await findDoctor(db, test.id))?.started).toBe(true);
	});
});

describe('importing', () => {
	it('previews without writing anything', async () => {
		const { doctor } = await newDoctorInSetup();
		const preview = (await previewImport(db, doctor.id, FILES, TODAY)) as ImportPreview;
		expect(preview.errorCount).toBe(0);
		expect(preview.counts).toEqual({ patients: 3, encounters: 3, prescriptionItems: 2, prescriptionChanges: 1, possibleDuplicates: 2 });
		expect(preview.newMedications).toEqual(['Remédio Antigo Inventado 5 mg']);
		expect(preview.sha256).toBe(filesSha256(FILES));
		expect(await db.select().from(patients)).toEqual([]);
	});

	it('imports every row into the doctor, repeated CPF included, with the admin as author and one history entry per record', async () => {
		const { admin, doctor } = await newDoctorInSetup();
		const batch = await importOk(admin.id, doctor.id);
		expect(batch).toMatchObject({ doctorId: doctor.id, createdBy: admin.id, patients: 3, encounters: 4, prescriptionItems: 2 });

		const imported = await db.select().from(patients).orderBy(patients.createdAt);
		expect(imported.map((p) => [p.importCode, p.name, p.cpf])).toEqual([
			['10', 'Ana Fictícia', '52998224725'],
			['11', 'Ana F. Repetida', '52998224725'],
			['12', 'Bruno Fictício', null]
		]);
		expect(imported.every((p) => p.doctorId === doctor.id && p.createdBy === admin.id && p.importBatchId === batch.id)).toBe(true);
		expect(imported[0]).toMatchObject({ birthDate: '1980-05-17', phones: ['(21) 99999-0000'], address: 'Rua Fictícia, 1' });

		const rows = await db.select().from(encounters).orderBy(encounters.createdAt);
		expect(rows.map((e) => [e.kind, e.occurredOn])).toEqual([
			['consultation', '2024-02-10'],
			['consultation', '2024-05-18'],
			['consultation', '2024-03-01'],
			['prescription_change', '2024-01-01']
		]);

		const audit = await db.select().from(auditEvents).where(eq(auditEvents.action, 'import'));
		// 3 patients + 4 entries + 2 medications, and one on the doctor's account
		expect(audit).toHaveLength(10);
		expect(audit.every((a) => a.actorId === admin.id)).toBe(true);
	});

	it('links catalog medications, registers unknown ones for this doctor only, and builds the prescription history', async () => {
		const { admin, doctor } = await newDoctorInSetup();
		await importOk(admin.id, doctor.id);
		const [ana] = await db.select().from(patients).where(eq(patients.importCode, '10'));
		const items = await db.select().from(prescriptionItems).where(eq(prescriptionItems.patientId, ana.id));
		const losartana = items.find((i) => i.medicationName.startsWith('Losartana'))!;
		const [catalog] = await db.select().from(medications).where(eq(medications.id, losartana.medicationId!));
		expect(catalog.doctorId).toBeNull();
		const old = items.find((i) => i.medicationName.startsWith('Remédio'))!;
		const [own] = await db.select().from(medications).where(eq(medications.id, old.medicationId!));
		expect(own.doctorId).toBe(doctor.id);
		expect(old).toMatchObject({ fromOtherDoctor: true, otherDoctorName: 'Dr. Fictício Externo', dosage: '2x ao dia' });

		const timeline = await loadTimeline(db, doctor.id, ana.id);
		expect(currentPrescription(timeline, TODAY).map((i) => i.medicationName)).toEqual(['Losartana potássica 50 mg, comprimido']);
		const byId = new Map(timeline.encounters.map((e) => [e.id, e]));
		expect(byId.get(old.startedEncounterId)?.kind).toBe('prescription_change');
		expect(byId.get(old.stoppedEncounterId!)?.occurredOn).toBe('2024-05-18');
	});

	it('writes nothing when the file has an error, and refuses a file that is not the one previewed', async () => {
		const { admin, doctor } = await newDoctorInSetup();
		const broken = [PATIENTS, csv('consultas.csv', 'codigo_paciente;data;texto\n99;10/02/2024;Paciente que não existe\n')];
		const result = await commitImport(db, admin.id, doctor.id, broken, filesSha256(broken), TODAY);
		expect('preview' in result && result.preview.errors.map((e) => e.message)).toEqual([
			'O paciente de código 99 não está na aba Pacientes nem numa importação anterior.'
		]);
		expect(await commitImport(db, admin.id, doctor.id, FILES, filesSha256([PATIENTS]), TODAY)).toEqual({ changed: true });
		expect(await db.select().from(patients)).toEqual([]);
		expect(await db.select().from(importBatches)).toEqual([]);
	});

	it('a later import may refer to patients of an earlier one, but not reuse their codes', async () => {
		const { admin, doctor } = await newDoctorInSetup();
		await importOk(admin.id, doctor.id, [PATIENTS]);
		const more = [csv('consultas.csv', 'codigo_paciente;data;texto\n12;05/06/2024;Consulta em outro arquivo\n')];
		await importOk(admin.id, doctor.id, more);
		const again = (await previewImport(db, doctor.id, [PATIENTS], TODAY)) as ImportPreview;
		expect(again.errors.map((e) => e.message)).toContain('O código 10 já foi usado numa importação anterior deste médico.');
		// The repeated CPF also matches the patients already imported
		expect(again.warnings.some((w) => w.message.includes('já está neste médico'))).toBe(true);
	});

	it('keeps doctors apart: the data goes only to the chosen doctor, and codes are per doctor', async () => {
		const { admin, doctor } = await newDoctorInSetup();
		const other = await createDoctorAccount(db, admin.id, { name: 'Dr. Outro Fictício', email: 'outro@exemplo.com' });
		if ('emailTaken' in other) throw new Error('unexpected');
		await importOk(admin.id, doctor.id);
		expect((await listPatients(db, other.id)).total).toBe(0);
		expect((await listPatients(db, doctor.id)).total).toBe(3);
		// The same codes in another doctor are fine, and earlier patients of another doctor are not found
		const ref = [csv('consultas.csv', 'codigo_paciente;data;texto\n10;05/06/2024;Não é deste médico\n')];
		const preview = (await previewImport(db, other.id, ref, TODAY)) as ImportPreview;
		expect(preview.errorCount).toBe(1);
		await importOk(admin.id, other.id, [PATIENTS]);
	});

	it('refuses to import after the practice was started, in the app and in the database', async () => {
		const { admin, doctor } = await newDoctorInSetup();
		await startPractice(db, admin.id, doctor.id);
		expect(await previewImport(db, doctor.id, FILES, TODAY)).toEqual({ refused: expect.stringMatching(/em configuração/) });
		expect(await commitImport(db, admin.id, doctor.id, FILES, filesSha256(FILES), TODAY)).toEqual({ refused: expect.any(String) });
		await expect(
			db.insert(importBatches).values({
				doctorId: doctor.id,
				createdBy: admin.id,
				fileName: 'x.csv',
				fileSha256: 'x',
				fileBytes: 1,
				patients: 0,
				encounters: 0,
				prescriptionItems: 0
			})
		).rejects.toThrow();
		// An admin account is never a target either
		expect(await previewImport(db, admin.id, FILES, TODAY)).toHaveProperty('refused');
	});

	it('an import record is never changed, and goes away only with a test doctor', async () => {
		const admin = await createAdmin(db);
		const test = await createTestDoctor(db, admin.id, 'Teste Importação');
		const batch = await importOk(admin.id, test.id);
		await expect(db.update(importBatches).set({ fileName: 'outro' }).where(eq(importBatches.id, batch.id))).rejects.toThrow();
		expect(await deleteTestDoctor(db, test.id)).toBe(true);
		expect(await db.select().from(importBatches)).toEqual([]);
		expect(await db.select({ n: sql<number>`count(*)::int` }).from(patients)).toEqual([{ n: 0 }]);

		const { doctor } = await newDoctorInSetup();
		const real = await importOk(admin.id, doctor.id);
		await expect(db.delete(importBatches).where(eq(importBatches.id, real.id))).rejects.toThrow();
	});
});
