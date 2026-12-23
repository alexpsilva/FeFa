// User accounts, managed by admins on the Usuários screen. Admins only ever change doctor
// accounts here: admin accounts are added and changed only directly in the database, so no
// function in this file touches a row whose role is not 'doctor'. Every change is recorded in
// audit_events (entity 'user') with the admin who made it.
//
// Test doctors (test_expires_at set) are the one exception to "nothing is ever deleted": they
// and all of their data are deleted for good when they expire, or when an admin deletes them.
// Database triggers refuse to delete any row that does not belong to a test doctor.
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { Db } from './db';
import {
	auditEvents,
	encounters,
	importBatches,
	medications,
	patients,
	issuedPrescriptions,
	prescriptionItems,
	prescriptionTemplates,
	refreshTokens,
	TEST_DOCTOR_DAYS,
	users,
	type User
} from './db/schema';
import { notExpired } from './auth/accounts';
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
	active: users.active,
	testExpiresAt: users.testExpiresAt,
	/** Null while a doctor is in setup (before "Iniciar consultório"). */
	startedAt: users.startedAt
};

/**
 * Every account, admins first, then by name; test doctors that expired are gone already.
 * Account data only, never clinical data.
 */
export async function listUsers(db: Db) {
	return db.select(listColumns).from(users).where(notExpired()).orderBy(asc(users.role), asc(users.name));
}

export async function getUser(db: Db, id: string) {
	const [user] = await db
		.select({
			...listColumns,
			passwordSetAt: users.passwordSetAt,
			createdAt: users.createdAt,
			updatedAt: users.updatedAt,
			crmNumber: users.crmNumber,
			crmUf: users.crmUf,
			officeAddress: users.officeAddress,
			phone: users.phone
		})
		.from(users)
		.where(and(eq(users.id, id), notExpired()));
	return user ?? null;
}

/** A real doctor account (never an admin, never a test doctor). */
const realDoctor = (id: string) => and(eq(users.id, id), eq(users.role, 'doctor'), isNull(users.testExpiresAt));

/**
 * Adds a doctor account. The profile is always doctor: admins are added only in the database. A
 * new doctor starts in setup: the admin may import earlier records, and the doctor signs in only
 * after "Iniciar consultório" (Alex, 2026-12-23).
 */
export async function createDoctor(db: Db, adminId: string, input: UserInput): Promise<User | EmailTaken> {
	try {
		return await db.transaction(async (tx) => {
			const [user] = await tx
				.insert(users)
				.values({ name: input.name.trim(), email: normalizeEmail(input.email), role: 'doctor', startedAt: null })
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
				.where(realDoctor(id))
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
			.where(realDoctor(id))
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

/**
 * "Iniciar consultório": ends the setup of a doctor, for good. From now on the doctor signs in
 * (and a test doctor can be used with "Entrar como"), and no import is possible any more. Returns
 * false when the account is not a doctor in setup. Waits for an import that is running (both lock
 * the account row).
 */
export async function startPractice(db: Db, adminId: string, id: string): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [doctor] = await tx
			.select({ id: users.id })
			.from(users)
			.where(and(eq(users.id, id), eq(users.role, 'doctor'), isNull(users.startedAt), notExpired()))
			.for('update');
		if (!doctor) return false;
		await tx.update(users).set({ startedAt: sql`now()`, updatedAt: new Date() }).where(eq(users.id, id));
		await tx.insert(auditEvents).values({ actorId: adminId, entity: 'user', entityId: id, action: 'start' });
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

// ---------------------------------------------------------------------------------------------
// Test doctors

/**
 * Adds a test doctor: a name only, no email, gone after TEST_DOCTOR_DAYS days. Like any new doctor
 * it starts in setup, so an admin can try an import on it before "Iniciar consultório".
 */
export async function createTestDoctor(db: Db, adminId: string, name: string): Promise<User> {
	return db.transaction(async (tx) => {
		const [user] = await tx
			.insert(users)
			.values({
				name: name.trim(),
				role: 'doctor',
				startedAt: null,
				testExpiresAt: sql`now() + make_interval(days => ${TEST_DOCTOR_DAYS})`
			})
			.returning();
		await tx.insert(auditEvents).values({ actorId: adminId, entity: 'user', entityId: user.id, action: 'create' });
		return user;
	});
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Deletes test doctors and everything they own, for good. Real accounts are never touched. */
async function purge(tx: Tx, ids: string[]): Promise<number> {
	if (ids.length === 0) return 0;
	// Children first, so no foreign key points at a row that is gone
	await tx.delete(issuedPrescriptions).where(inArray(issuedPrescriptions.doctorId, ids));
	await tx.delete(prescriptionTemplates).where(inArray(prescriptionTemplates.doctorId, ids));
	await tx.delete(prescriptionItems).where(inArray(prescriptionItems.doctorId, ids));
	await tx.delete(encounters).where(inArray(encounters.doctorId, ids));
	await tx.delete(patients).where(inArray(patients.doctorId, ids));
	await tx.delete(importBatches).where(inArray(importBatches.doctorId, ids));
	await tx.delete(medications).where(inArray(medications.doctorId, ids));
	await tx
		.delete(auditEvents)
		.where(or(inArray(auditEvents.actorId, ids), and(eq(auditEvents.entity, 'user'), inArray(auditEvents.entityId, ids))));
	await tx.delete(refreshTokens).where(inArray(refreshTokens.userId, ids));
	const deleted = await tx
		.delete(users)
		.where(and(inArray(users.id, ids), isNotNull(users.testExpiresAt)))
		.returning({ id: users.id });
	return deleted.length;
}

/** "Excluir agora": deletes one test doctor and all of its data. False if it is not a test doctor. */
export async function deleteTestDoctor(db: Db, id: string): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [doctor] = await tx
			.select({ id: users.id })
			.from(users)
			.where(and(eq(users.id, id), isNotNull(users.testExpiresAt)))
			.for('update');
		if (!doctor) return false;
		return (await purge(tx, [doctor.id])) === 1;
	});
}

/** The daily cleanup: deletes every test doctor whose time is up. Returns how many. */
export async function purgeExpiredTestDoctors(db: Db): Promise<number> {
	return db.transaction(async (tx) => {
		const expired = await tx
			.select({ id: users.id })
			.from(users)
			.where(and(isNotNull(users.testExpiresAt), lte(users.testExpiresAt, sql`now()`)))
			.for('update');
		return purge(
			tx,
			expired.map((u) => u.id)
		);
	});
}
