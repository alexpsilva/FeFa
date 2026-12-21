import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { auditEvents, refreshTokens, users } from '../../src/lib/server/db/schema';
import { issueRefreshToken, rotateRefreshToken } from '../../src/lib/server/auth/tokens';
import { findActiveUser, findActiveUserByEmail, findDoctor } from '../../src/lib/server/auth/accounts';
import { searchMedications } from '../../src/lib/server/prescriptions';
import {
	adminAccessLog,
	createDoctor as createDoctorAccount,
	listUsers,
	logAdminAccess,
	setDoctorActive,
	updateDoctor,
	userHistory
} from '../../src/lib/server/users';
import { createAdmin, createDoctor, openTestDb, truncateAll } from './helpers';

const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

async function openSessions(userId: string) {
	return db
		.select()
		.from(refreshTokens)
		.where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}

describe('accounts an admin manages', () => {
	it('adds a doctor with a lowercased email and records who added it', async () => {
		const admin = await createAdmin(db);
		const user = await createDoctorAccount(db, admin.id, { name: ' Dra. Nova Teste ', email: ' Nova.Teste@Exemplo.com ' });
		if ('emailTaken' in user) throw new Error('unexpected');
		expect(user).toMatchObject({ name: 'Dra. Nova Teste', email: 'nova.teste@exemplo.com', role: 'doctor', active: true });

		const [event] = await db.select().from(auditEvents).where(eq(auditEvents.entityId, user.id));
		expect(event).toMatchObject({ actorId: admin.id, entity: 'user', action: 'create' });
	});

	it('refuses a second account with the same email, whatever the case', async () => {
		const admin = await createAdmin(db);
		await createDoctor(db, { email: 'repetido@exemplo.com' });
		expect(await createDoctorAccount(db, admin.id, { name: 'Outra', email: 'REPETIDO@exemplo.com' })).toEqual({ emailTaken: true });
	});

	it('changes name and email with the previous values in the history, and ends sessions of the old email', async () => {
		const admin = await createAdmin(db, { name: 'Admin Fictício' });
		const doctor = await createDoctor(db, { name: 'Dra. Antes', email: 'antes@exemplo.com' });
		await issueRefreshToken(db, doctor.id, 30);

		const updated = await updateDoctor(db, admin.id, doctor.id, { name: 'Dra. Depois', email: 'Depois@Exemplo.com' });
		expect(updated).toMatchObject({ name: 'Dra. Depois', email: 'depois@exemplo.com' });
		expect(await openSessions(doctor.id)).toHaveLength(0);

		const history = await userHistory(db, doctor.id);
		expect(history).toHaveLength(1);
		expect(history[0]).toMatchObject({
			action: 'update',
			actorName: 'Admin Fictício',
			before: { name: 'Dra. Antes', email: 'antes@exemplo.com' }
		});
	});

	it('keeps sessions when only the name changes, and records nothing when nothing changes', async () => {
		const admin = await createAdmin(db);
		const doctor = await createDoctor(db, { name: 'Dra. Igual', email: 'igual@exemplo.com' });
		await issueRefreshToken(db, doctor.id, 30);
		await updateDoctor(db, admin.id, doctor.id, { name: 'Dra. Igual', email: 'igual@exemplo.com' });
		expect(await userHistory(db, doctor.id)).toHaveLength(0);
		await updateDoctor(db, admin.id, doctor.id, { name: 'Dra. Outro Nome', email: 'igual@exemplo.com' });
		expect(await openSessions(doctor.id)).toHaveLength(1);
	});

	it('refuses an email that another account uses', async () => {
		const admin = await createAdmin(db);
		await createDoctor(db, { email: 'ocupado@exemplo.com' });
		const doctor = await createDoctor(db);
		expect(await updateDoctor(db, admin.id, doctor.id, { name: 'X', email: 'ocupado@exemplo.com' })).toEqual({ emailTaken: true });
	});

	it('deactivates a doctor, ending every session at once, and activates again', async () => {
		const admin = await createAdmin(db);
		const doctor = await createDoctor(db);
		const token = await issueRefreshToken(db, doctor.id, 30);

		expect(await setDoctorActive(db, admin.id, doctor.id, false)).toBe(true);
		expect(await openSessions(doctor.id)).toHaveLength(0);
		expect(await rotateRefreshToken(db, token, 30)).toEqual({ kind: 'invalid' });
		expect(await findActiveUser(db, doctor.id)).toBeNull();

		expect(await setDoctorActive(db, admin.id, doctor.id, true)).toBe(true);
		expect(await findActiveUser(db, doctor.id)).toMatchObject({ id: doctor.id, role: 'doctor' });
		expect((await userHistory(db, doctor.id)).map((e) => e.action)).toEqual(['activate', 'deactivate']);
	});

	it('never changes an admin account: admins are managed only in the database', async () => {
		const admin = await createAdmin(db);
		const otherAdmin = await createAdmin(db, { email: 'outro.admin@exemplo.com' });
		expect(await updateDoctor(db, admin.id, otherAdmin.id, { name: 'Trocado', email: 'trocado@exemplo.com' })).toBeNull();
		expect(await setDoctorActive(db, admin.id, otherAdmin.id, false)).toBe(false);
		expect(await setDoctorActive(db, admin.id, admin.id, false)).toBe(false);
		const [row] = await db.select().from(users).where(eq(users.id, otherAdmin.id));
		expect(row).toMatchObject({ name: otherAdmin.name, email: 'outro.admin@exemplo.com', active: true, role: 'admin' });
	});

	it('the database refuses an unknown profile', async () => {
		await expect(
			db.execute(sql`insert into users (name, email, role) values ('X', 'perfil@exemplo.com', 'recepcionista')`)
		).rejects.toThrow();
	});

	it('lists account data only', async () => {
		await createAdmin(db, { name: 'Admin Fictício' });
		await createDoctor(db, { name: 'Dra. Lista' });
		const list = await listUsers(db);
		expect(list.map((u) => u.role)).toEqual(['admin', 'doctor']);
		expect(Object.keys(list[0]).sort()).toEqual(['active', 'email', 'id', 'name', 'role', 'testExpiresAt']);
	});
});

describe('account checks used on every request', () => {
	it('finds only active accounts, by id or by verified email', async () => {
		const doctor = await createDoctor(db, { email: 'ativa@exemplo.com' });
		const admin = await createAdmin(db, { email: 'chefe@exemplo.com' });
		const inactive = await createDoctor(db, { email: 'inativa@exemplo.com', active: false });

		expect(await findActiveUser(db, doctor.id)).toMatchObject({ role: 'doctor' });
		expect(await findActiveUser(db, admin.id)).toMatchObject({ role: 'admin' });
		expect(await findActiveUser(db, inactive.id)).toBeNull();
		expect(await findActiveUser(db, 'not-a-uuid')).toBeNull();

		expect(await findActiveUserByEmail(db, ' ATIVA@exemplo.com')).toEqual({ id: doctor.id });
		expect(await findActiveUserByEmail(db, 'chefe@exemplo.com')).toEqual({ id: admin.id });
		expect(await findActiveUserByEmail(db, 'inativa@exemplo.com')).toBeNull();
		expect(await findActiveUserByEmail(db, 'ninguem@exemplo.com')).toBeNull();
	});

	it('"Ver como" only ever targets a doctor account', async () => {
		const doctor = await createDoctor(db, { active: false });
		const admin = await createAdmin(db);
		expect(await findDoctor(db, doctor.id)).toMatchObject({ id: doctor.id });
		expect(await findDoctor(db, admin.id)).toBeNull();
	});

	it('medication suggestions answer only an active doctor, in the same query', async () => {
		const doctor = await createDoctor(db);
		const admin = await createAdmin(db);
		expect((await searchMedications(db, doctor.id, 'losartana')).length).toBeGreaterThan(0);
		expect(await searchMedications(db, admin.id, 'losartana')).toEqual([]);
		await db.update(users).set({ active: false }).where(eq(users.id, doctor.id));
		expect(await searchMedications(db, doctor.id, 'losartana')).toEqual([]);
	});
});

describe('record of admin access to clinical data', () => {
	it('keeps every page an admin opened, newest first, with the admin name', async () => {
		const admin = await createAdmin(db, { name: 'Admin Fictício' });
		const doctor = await createDoctor(db);
		const other = await createDoctor(db);
		await logAdminAccess(db, admin.id, doctor.id, '/pacientes');
		await new Promise((r) => setTimeout(r, 5));
		await logAdminAccess(db, admin.id, doctor.id, '/pacientes/abc');
		const log = await adminAccessLog(db, doctor.id);
		expect(log.map((e) => e.path)).toEqual(['/pacientes/abc', '/pacientes']);
		expect(log[0].adminName).toBe('Admin Fictício');
		expect(await adminAccessLog(db, other.id)).toEqual([]);
	});
});
