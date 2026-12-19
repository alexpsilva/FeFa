// User accounts, managed by admins on the Usuários screen. Admins only ever change doctor
// accounts here: admin accounts are added and changed only directly in the database, so no
// function in this file touches a row whose role is not 'doctor'. Every change is recorded in
// audit_events (entity 'user') with the admin who made it.
import { and, asc, desc, eq } from 'drizzle-orm';
import type { Db } from './db';
import { adminAccessEvents, auditEvents, users, type User } from './db/schema';
import { revokeAllRefreshTokens } from './auth/tokens';

export type UserInput = { name: string; email: string };

/** Another account already uses this email. */
export type EmailTaken = { emailTaken: true };

/** The database refused a second account with the same email (postgres.js error, maybe wrapped). */
function isEmailTaken(e: unknown): boolean {
	for (let err = e; typeof err === 'object' && err !== null; err = (err as { cause?: unknown }).cause) {
		const pg = err as { code?: string; constraint_name?: string };
		if (pg.code === '23505' && pg.constraint_name === 'users_email_key') return true;
	}
	return false;
}

export function normalizeEmail(email: string) {
	return email.trim().toLowerCase();
}

const listColumns = {
	id: users.id,
	name: users.name,
	email: users.email,
	role: users.role,
	active: users.active
};

/** Every account, admins first, then by name. Account data only, never clinical data. */
export async function listUsers(db: Db) {
	return db.select(listColumns).from(users).orderBy(asc(users.role), asc(users.name));
}

export async function getUser(db: Db, id: string) {
	const [user] = await db
		.select({ ...listColumns, createdAt: users.createdAt, updatedAt: users.updatedAt })
		.from(users)
		.where(eq(users.id, id));
	return user ?? null;
}

/** Adds a doctor account. The profile is always doctor: admins are added only in the database. */
export async function createDoctor(db: Db, adminId: string, input: UserInput): Promise<User | EmailTaken> {
	try {
		return await db.transaction(async (tx) => {
			const [user] = await tx
				.insert(users)
				.values({ name: input.name.trim(), email: normalizeEmail(input.email), role: 'doctor' })
				.returning();
			await tx.insert(auditEvents).values({ actorId: adminId, entity: 'user', entityId: user.id, action: 'create' });
			return user;
		});
	} catch (e) {
		if (isEmailTaken(e)) return { emailTaken: true };
		throw e;
	}
}

/**
 * Changes a doctor's name or email. Returns null when there is no doctor with this id (admins
 * are never changed here). The previous values go to the change history.
 */
export async function updateDoctor(
	db: Db,
	adminId: string,
	id: string,
	input: UserInput
): Promise<User | EmailTaken | null> {
	try {
		return await db.transaction(async (tx) => {
			const [before] = await tx
				.select()
				.from(users)
				.where(and(eq(users.id, id), eq(users.role, 'doctor')))
				.for('update');
			if (!before) return null;
			const name = input.name.trim();
			const email = normalizeEmail(input.email);
			if (before.name === name && before.email === email) return before;
			const [user] = await tx
				.update(users)
				.set({ name, email, updatedAt: new Date() })
				.where(eq(users.id, id))
				.returning();
			await tx.insert(auditEvents).values({
				actorId: adminId,
				entity: 'user',
				entityId: id,
				action: 'update',
				before: { name: before.name, email: before.email }
			});
			if (before.email !== email) {
				// Open sessions were opened with the old Google account
				await revokeAllRefreshTokens(tx, id);
			}
			return user;
		});
	} catch (e) {
		if (isEmailTaken(e)) return { emailTaken: true };
		throw e;
	}
}

/**
 * Activates or deactivates a doctor. Deactivating also ends every open session; the account and
 * all of its records are kept. Returns false when there is no doctor with this id.
 */
export async function setDoctorActive(db: Db, adminId: string, id: string, active: boolean): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [before] = await tx
			.select({ active: users.active })
			.from(users)
			.where(and(eq(users.id, id), eq(users.role, 'doctor')))
			.for('update');
		if (!before) return false;
		if (before.active === active) return true;
		await tx.update(users).set({ active, updatedAt: new Date() }).where(eq(users.id, id));
		if (!active) await revokeAllRefreshTokens(tx, id);
		await tx.insert(auditEvents).values({
			actorId: adminId,
			entity: 'user',
			entityId: id,
			action: active ? 'activate' : 'deactivate'
		});
		return true;
	});
}

/** Account changes, newest first, with the name of who made each one. */
export async function userHistory(db: Db, id: string) {
	return db
		.select({
			action: auditEvents.action,
			before: auditEvents.before,
			at: auditEvents.at,
			actorName: users.name
		})
		.from(auditEvents)
		.innerJoin(users, eq(users.id, auditEvents.actorId))
		.where(and(eq(auditEvents.entity, 'user'), eq(auditEvents.entityId, id)))
		.orderBy(desc(auditEvents.at));
}

/** Records one page an admin opened in "Ver como". */
export async function logAdminAccess(db: Db, adminId: string, userId: string, path: string) {
	await db.insert(adminAccessEvents).values({ adminId, userId, path: path.slice(0, 500) });
}

/** The latest pages admins opened in this doctor's records, newest first. */
export async function adminAccessLog(db: Db, userId: string, limit = 50) {
	return db
		.select({ path: adminAccessEvents.path, at: adminAccessEvents.at, adminName: users.name })
		.from(adminAccessEvents)
		.innerJoin(users, eq(users.id, adminAccessEvents.adminId))
		.where(eq(adminAccessEvents.userId, userId))
		.orderBy(desc(adminAccessEvents.at))
		.limit(limit);
}
