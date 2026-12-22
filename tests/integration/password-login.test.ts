// Password sign-in (Alex, 2026-12-22): one-time links an admin generates, the password they set,
// sign-in with it, and the 15-minute block after 5 wrong passwords. Real PostgreSQL, fake people.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { auditEvents, loginFailures, passwordLinks, refreshTokens, users } from '../../src/lib/server/db/schema';
import { issueRefreshToken } from '../../src/lib/server/auth/tokens';
import { hashPassword } from '../../src/lib/server/auth/password';
import { createPasswordLink, findPasswordLink, setPasswordWithLink } from '../../src/lib/server/auth/password-links';
import { signInWithPassword } from '../../src/lib/server/auth/password-login';
import { BLOCK_MS, pruneSignInFailures, signInBlockedUntil } from '../../src/lib/server/auth/login-limits';
import { setDoctorActive } from '../../src/lib/server/users';
import { createAdmin, createDoctor, openTestDb, truncateAll } from './helpers';

const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

const PASSWORD = 'uma frase de teste comprida';
const IP = '203.0.113.7';

async function withPassword(overrides: Parameters<typeof createDoctor>[1] = {}) {
	const user = await createDoctor(db, overrides);
	await db.update(users).set({ passwordHash: await hashPassword(PASSWORD), passwordSetAt: new Date() }).where(eq(users.id, user.id));
	return user;
}

async function linkFor(adminId: string, userId: string) {
	const link = await createPasswordLink(db, adminId, userId);
	if (!link) throw new Error('expected a link');
	return link.token;
}

const openSessions = (userId: string) =>
	db.select().from(refreshTokens).where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));

describe('password links', () => {
	it('lets an admin generate a 24-hour link for a doctor, storing only its hash, and records it', async () => {
		const admin = await createAdmin(db);
		const doctor = await createDoctor(db);
		const link = await createPasswordLink(db, admin.id, doctor.id);
		expect(link?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		const hours = (link!.expiresAt.getTime() - Date.now()) / 3_600_000;
		expect(hours).toBeGreaterThan(23.9);
		expect(hours).toBeLessThanOrEqual(24);

		const rows = await db.select().from(passwordLinks);
		expect(rows).toHaveLength(1);
		expect(rows[0].tokenHash).not.toBe(link!.token);
		expect(rows[0]).toMatchObject({ userId: doctor.id, createdBy: admin.id, usedAt: null });
		const events = await db.select().from(auditEvents).where(eq(auditEvents.entityId, doctor.id));
		expect(events).toMatchObject([{ actorId: admin.id, action: 'password_link' }]);
		expect(await findPasswordLink(db, link!.token)).toMatchObject({ name: doctor.name, email: doctor.email, hasPassword: false });
	});

	it('gives the admin a link for their own account, but never for another admin, a test doctor or an inactive doctor', async () => {
		const admin = await createAdmin(db);
		const otherAdmin = await createAdmin(db);
		const testDoctor = await createDoctor(db, { email: null, testExpiresAt: new Date(Date.now() + 86_400_000) });
		const inactive = await createDoctor(db, { active: false });
		expect(await createPasswordLink(db, admin.id, admin.id)).not.toBeNull();
		expect(await createPasswordLink(db, admin.id, otherAdmin.id)).toBeNull();
		expect(await createPasswordLink(db, admin.id, testDoctor.id)).toBeNull();
		expect(await createPasswordLink(db, admin.id, inactive.id)).toBeNull();
		expect(await createPasswordLink(db, admin.id, '00000000-0000-4000-8000-000000000000')).toBeNull();
	});

	it('sets the password once, ends every open session and records that the user set it', async () => {
		const admin = await createAdmin(db);
		const doctor = await createDoctor(db);
		await issueRefreshToken(db, doctor.id, 30);
		const token = await linkFor(admin.id, doctor.id);

		expect(await setPasswordWithLink(db, token, PASSWORD)).toEqual({ email: doctor.email });
		const [row] = await db.select().from(users).where(eq(users.id, doctor.id));
		expect(row.passwordHash).toMatch(/^\$argon2id\$/);
		expect(row.passwordSetAt).not.toBeNull();
		expect(await openSessions(doctor.id)).toHaveLength(0);
		const [event] = await db
			.select()
			.from(auditEvents)
			.where(and(eq(auditEvents.entityId, doctor.id), eq(auditEvents.action, 'password_set')));
		expect(event.actorId).toBe(doctor.id);

		// The link is used up
		expect(await findPasswordLink(db, token)).toBeNull();
		expect(await setPasswordWithLink(db, token, 'outra senha bem comprida')).toBeNull();
		expect((await signInWithPassword(db, doctor.email!, PASSWORD, IP)).kind).toBe('ok');
	});

	it('ends the earlier link when a new one is generated, and refuses expired links and links of deactivated accounts', async () => {
		const admin = await createAdmin(db);
		const doctor = await createDoctor(db);
		const first = await linkFor(admin.id, doctor.id);
		const second = await linkFor(admin.id, doctor.id);
		expect(await findPasswordLink(db, first)).toBeNull();
		expect(await findPasswordLink(db, second)).not.toBeNull();

		await db.update(passwordLinks).set({ expiresAt: sql`now() - interval '1 minute'` });
		expect(await setPasswordWithLink(db, second, PASSWORD)).toBeNull();

		const third = await linkFor(admin.id, doctor.id);
		await setDoctorActive(db, admin.id, doctor.id, false);
		expect(await findPasswordLink(db, third)).toBeNull();
		expect(await setPasswordWithLink(db, third, PASSWORD)).toBeNull();
		expect(await findPasswordLink(db, 'nao-e-um-token')).toBeNull();
	});

	it('is never deleted, and test doctors can never hold a password', async () => {
		const admin = await createAdmin(db);
		const doctor = await createDoctor(db);
		await linkFor(admin.id, doctor.id);
		await expect(db.delete(passwordLinks)).rejects.toThrow();
		const testDoctor = await createDoctor(db, { email: null, testExpiresAt: new Date(Date.now() + 86_400_000) });
		await expect(db.update(users).set({ passwordHash: 'x' }).where(eq(users.id, testDoctor.id))).rejects.toThrow();
	});
});

describe('signing in with a password', () => {
	it('signs in an active account with the right password, whatever the case of the email', async () => {
		const doctor = await withPassword();
		expect(await signInWithPassword(db, `  ${doctor.email!.toUpperCase()} `, PASSWORD, IP)).toEqual({ kind: 'ok', userId: doctor.id });
		const admin = await createAdmin(db);
		await db.update(users).set({ passwordHash: await hashPassword(PASSWORD) }).where(eq(users.id, admin.id));
		expect((await signInWithPassword(db, admin.email!, PASSWORD, IP)).kind).toBe('ok');
	});

	it('gives the same answer for a wrong password, an unknown email, an account without password and a deactivated account', async () => {
		const doctor = await withPassword();
		const googleOnly = await createDoctor(db);
		const inactive = await withPassword({ active: false });
		expect(await signInWithPassword(db, doctor.email!, 'senha errada qualquer', IP)).toEqual({ kind: 'invalid' });
		expect(await signInWithPassword(db, 'ninguem@exemplo.com', PASSWORD, IP)).toEqual({ kind: 'invalid' });
		expect(await signInWithPassword(db, googleOnly.email!, PASSWORD, IP)).toEqual({ kind: 'invalid' });
		expect(await signInWithPassword(db, inactive.email!, PASSWORD, IP)).toEqual({ kind: 'invalid' });
		expect(await signInWithPassword(db, doctor.email!, '', IP)).toEqual({ kind: 'invalid' });
		expect(await db.select().from(loginFailures)).toHaveLength(4);
	});

	it('blocks an email for 15 minutes after 5 wrong passwords, even with the right one, and Google is not affected', async () => {
		const doctor = await withPassword();
		for (let i = 0; i < 4; i++) await signInWithPassword(db, doctor.email!, `errada ${i} comprida`, IP);
		expect((await signInWithPassword(db, doctor.email!, PASSWORD, IP)).kind).toBe('ok');
		await signInWithPassword(db, doctor.email!, 'errada 5 comprida', IP);

		const blocked = await signInWithPassword(db, doctor.email!, PASSWORD, IP);
		expect(blocked.kind).toBe('blocked');
		if (blocked.kind !== 'blocked') return;
		const minutes = (blocked.until.getTime() - Date.now()) / 60_000;
		expect(minutes).toBeGreaterThan(14.9);
		expect(minutes).toBeLessThanOrEqual(15);
		// Refused attempts do not count, so the block cannot be stretched
		expect(await db.select().from(loginFailures)).toHaveLength(5);

		// Another email from the same address still works
		const other = await withPassword();
		expect((await signInWithPassword(db, other.email!, PASSWORD, IP)).kind).toBe('ok');

		// 15 minutes later it opens again
		await db.update(loginFailures).set({ at: sql`${loginFailures.at} - make_interval(secs => ${BLOCK_MS / 1000 + 1})` });
		expect((await signInWithPassword(db, doctor.email!, PASSWORD, IP)).kind).toBe('ok');
	});

	it('does not block for 5 failures spread over more than 15 minutes', async () => {
		const doctor = await withPassword();
		for (let i = 0; i < 5; i++) {
			await db.insert(loginFailures).values({ email: doctor.email!, ip: IP, at: new Date(Date.now() - (5 - i) * 4 * 60_000) });
		}
		expect(await signInBlockedUntil(db, doctor.email!, IP)).toBeNull();
	});

	it('blocks an address after 20 failures across emails', async () => {
		const doctor = await withPassword();
		for (let i = 0; i < 20; i++) await signInWithPassword(db, `tentativa${i}@exemplo.com`, 'qualquer senha errada', IP);
		expect((await signInWithPassword(db, doctor.email!, PASSWORD, IP)).kind).toBe('blocked');
		expect((await signInWithPassword(db, doctor.email!, PASSWORD, '198.51.100.9')).kind).toBe('ok');
	});

	it('forgets failures older than a day in the daily cleanup', async () => {
		await db.insert(loginFailures).values([
			{ email: 'a@exemplo.com', ip: IP, at: new Date(Date.now() - 25 * 3_600_000) },
			{ email: 'b@exemplo.com', ip: IP }
		]);
		expect(await pruneSignInFailures(db)).toBe(1);
		expect(await db.select({ email: loginFailures.email }).from(loginFailures)).toEqual([{ email: 'b@exemplo.com' }]);
	});
});
