import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
	adminAccessEvents,
	auditEvents,
	encounters,
	medications,
	patients,
	prescriptionItems,
	users
} from '../../src/lib/server/db/schema';
import { findActiveUser, findDoctor } from '../../src/lib/server/auth/accounts';
import { issueRefreshToken, rotateRefreshToken } from '../../src/lib/server/auth/tokens';
import { createPatient, softDeletePatient } from '../../src/lib/server/records';
import { searchMedications } from '../../src/lib/server/prescriptions';
import {
	createTestDoctor,
	deleteTestDoctor,
	getUser,
	listUsers,
	logAdminAccess,
	purgeExpiredTestDoctors,
	setDoctorActive,
	updateDoctor
} from '../../src/lib/server/users';
import { createAdmin, createDoctor, createEncounter, openTestDb, patientInput, truncateAll } from './helpers';

const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

const DAY = 24 * 60 * 60 * 1000;

/** A doctor with a patient, an encounter, a prescription item, an own medication and access records. */
async function withRecords(doctorId: string, adminId: string) {
	const patient = await createPatient(db, doctorId, patientInput({ name: 'Paciente Fictício' }));
	await createEncounter(db, doctorId, patient.id, { occurredOn: '2026-01-10', note: 'Consulta fictícia' }, {
		current: [],
		added: [
			{
				itemId: null,
				remove: false,
				fields: {
					medicationName: 'Remédio Fictício Próprio 5 mg',
					medicationId: null,
					dosage: '1x',
					endsOn: null,
					fromOtherDoctor: false,
					otherDoctorName: null
				}
			}
		]
	});
	await logAdminAccess(db, adminId, doctorId, '/pacientes', 'GET');
	return patient;
}

async function countOwned(doctorId: string) {
	const [row] = await db.execute<{ p: number; e: number; i: number; m: number; a: number; l: number }>(sql`
		select
			(select count(*)::int from patients where doctor_id = ${doctorId}) as p,
			(select count(*)::int from encounters where doctor_id = ${doctorId}) as e,
			(select count(*)::int from prescription_items where doctor_id = ${doctorId}) as i,
			(select count(*)::int from medications where doctor_id = ${doctorId}) as m,
			(select count(*)::int from audit_events where actor_id = ${doctorId} or entity_id = ${doctorId}) as a,
			(select count(*)::int from admin_access_events where user_id = ${doctorId}) as l`);
	return row;
}

describe('test doctors', () => {
	it('are created with a name only, no email, and expire after 7 days', async () => {
		const admin = await createAdmin(db);
		const doctor = await createTestDoctor(db, admin.id, ' Dra. Teste Efêmera ');
		expect(doctor).toMatchObject({ name: 'Dra. Teste Efêmera', email: null, role: 'doctor' });
		const days = (doctor.testExpiresAt!.getTime() - Date.now()) / DAY;
		expect(days).toBeGreaterThan(6.99);
		expect(days).toBeLessThan(7.01);
		const [event] = await db.select().from(auditEvents).where(eq(auditEvents.entityId, doctor.id));
		expect(event).toMatchObject({ actorId: admin.id, action: 'create', entity: 'user' });
	});

	it('never have a session of their own and cannot be edited or deactivated like real accounts', async () => {
		const admin = await createAdmin(db);
		const doctor = await createTestDoctor(db, admin.id, 'Dra. Teste');
		expect(await findActiveUser(db, doctor.id)).toBeNull();
		const token = await issueRefreshToken(db, doctor.id, 30);
		expect(await rotateRefreshToken(db, token, 30)).toEqual({ kind: 'invalid' });
		expect(await updateDoctor(db, admin.id, doctor.id, { name: 'X', email: 'x@exemplo.com' })).toBeNull();
		expect(await setDoctorActive(db, admin.id, doctor.id, false)).toBe(false);
	});

	it('are gone the moment they expire, before any cleanup runs', async () => {
		const admin = await createAdmin(db);
		const doctor = await createTestDoctor(db, admin.id, 'Dra. Vencida');
		expect(await findDoctor(db, doctor.id)).toMatchObject({ id: doctor.id });
		await db.update(users).set({ testExpiresAt: new Date(Date.now() - 1000) }).where(eq(users.id, doctor.id));
		expect(await findDoctor(db, doctor.id)).toBeNull();
		expect(await getUser(db, doctor.id)).toBeNull();
		expect((await listUsers(db)).map((u) => u.id)).not.toContain(doctor.id);
		expect(await searchMedications(db, doctor.id, 'losartana')).toEqual([]);
	});

	it('"Excluir agora" deletes the test doctor and everything it owns, and nothing else', async () => {
		const admin = await createAdmin(db);
		const real = await createDoctor(db);
		await withRecords(real.id, admin.id);
		const before = await countOwned(real.id);
		const doctor = await createTestDoctor(db, admin.id, 'Dra. Teste');
		await withRecords(doctor.id, admin.id);
		expect(await countOwned(doctor.id)).toMatchObject({ p: 1, e: 1, i: 1, m: 1 });

		expect(await deleteTestDoctor(db, doctor.id)).toBe(true);
		expect(await countOwned(doctor.id)).toEqual({ p: 0, e: 0, i: 0, m: 0, a: 0, l: 0 });
		expect(await db.select().from(users).where(eq(users.id, doctor.id))).toEqual([]);
		expect(await countOwned(real.id)).toEqual(before);
		// A real doctor is never deleted this way
		expect(await deleteTestDoctor(db, real.id)).toBe(false);
		expect(await db.select().from(users).where(eq(users.id, real.id))).toHaveLength(1);
	});

	it('the daily cleanup deletes only the test doctors whose time is up', async () => {
		const admin = await createAdmin(db);
		const real = await createDoctor(db);
		const expired = await createTestDoctor(db, admin.id, 'Dra. Vencida');
		const current = await createTestDoctor(db, admin.id, 'Dra. Válida');
		await withRecords(expired.id, admin.id);
		await withRecords(current.id, admin.id);
		await db.update(users).set({ testExpiresAt: new Date(Date.now() - DAY) }).where(eq(users.id, expired.id));

		expect(await purgeExpiredTestDoctors(db)).toBe(1);
		const left = (await db.select({ id: users.id }).from(users)).map((u) => u.id);
		expect(left).toEqual(expect.arrayContaining([admin.id, real.id, current.id]));
		expect(left).not.toContain(expired.id);
		expect((await countOwned(current.id)).p).toBe(1);
		expect(await purgeExpiredTestDoctors(db)).toBe(0);
	});
});

describe('the database guard against deleting real data', () => {
	it('refuses to delete real accounts and any record of a real doctor, whatever the code does', async () => {
		const admin = await createAdmin(db);
		const real = await createDoctor(db);
		const patient = await withRecords(real.id, admin.id);
		const guarded = [
			db.delete(prescriptionItems).where(eq(prescriptionItems.doctorId, real.id)),
			db.delete(encounters).where(eq(encounters.doctorId, real.id)),
			db.delete(patients).where(eq(patients.id, patient.id)),
			db.delete(medications).where(eq(medications.doctorId, real.id)),
			db.delete(auditEvents).where(eq(auditEvents.actorId, real.id)),
			db.delete(adminAccessEvents).where(eq(adminAccessEvents.userId, real.id)),
			db.delete(users).where(eq(users.id, real.id)),
			db.delete(users).where(eq(users.id, admin.id)),
			// The shared catalog too
			db.delete(medications).where(sql`${medications.doctorId} is null and ${medications.nameSearch} like 'losartana%'`)
		];
		for (const statement of guarded) {
			await expect(statement).rejects.toThrow();
		}
		expect((await countOwned(real.id)).p).toBe(1);
		// Soft delete is an update and keeps working
		expect(await softDeletePatient(db, real.id, patient.id)).toBe(true);
	});

	it('refuses an account that mixes the two kinds', async () => {
		await expect(db.insert(users).values({ name: 'Sem email', role: 'doctor' })).rejects.toThrow();
		await expect(
			db.insert(users).values({ name: 'Teste com email', email: 'teste@exemplo.com', testExpiresAt: new Date(Date.now() + DAY) })
		).rejects.toThrow();
		await expect(db.insert(users).values({ name: 'Admin de teste', role: 'admin', testExpiresAt: new Date(Date.now() + DAY) })).rejects.toThrow();
	});
});
