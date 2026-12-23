// Account lookups used to authorize requests. No configuration or cookies here, so the
// integration tests can call them directly.
import { and, eq, gt, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { users, type UserRole } from '../db/schema';

export type SessionUser = {
	id: string;
	name: string;
	/** Null only for test doctors, which never sign in. */
	email: string | null;
	role: UserRole;
	/** Set only for test doctors. */
	testExpiresAt: Date | null;
	/**
	 * For a doctor: CRM number, CRM state and office address are filled in. Until then the doctor
	 * gets only "Meus dados" (hooks.server.ts). Always false for admins, who have none.
	 */
	profileComplete: boolean;
	/**
	 * False while a new doctor is in setup (before "Iniciar consultório"): the doctor cannot sign
	 * in yet, and a test doctor cannot be used with "Entrar como". Always true for admins.
	 */
	started: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const userColumns = {
	id: users.id,
	name: users.name,
	email: users.email,
	role: users.role,
	testExpiresAt: users.testExpiresAt,
	profileComplete: sql<boolean>`(${users.crmNumber} is not null and ${users.crmUf} is not null and ${users.officeAddress} is not null)`,
	started: sql<boolean>`(${users.startedAt} is not null)`
};

/** A practice that was started; admins always count as started (users_started_check). */
export const started = () => isNotNull(users.startedAt);

/** A real account, or a test doctor that has not expired yet. */
export const notExpired = () => or(isNull(users.testExpiresAt), gt(users.testExpiresAt, sql`now()`));

/**
 * The account behind a session, only while it is active and, for a doctor, once the practice was
 * started. Test doctors never have a session of their own (an admin uses them through "Entrar
 * como"). One lookup by primary key.
 */
export async function findActiveUser(db: Db, id: string): Promise<SessionUser | null> {
	if (!UUID.test(id)) return null;
	const [user] = await db
		.select(userColumns)
		.from(users)
		.where(and(eq(users.id, id), eq(users.active, true), isNull(users.testExpiresAt), started()));
	return user ?? null;
}

/**
 * A doctor account an admin may look at in "Ver como" (real doctors, active or not, read-only)
 * or use in "Entrar como" (test doctors that have not expired).
 */
export async function findDoctor(db: Db, id: string): Promise<SessionUser | null> {
	if (!UUID.test(id)) return null;
	const [user] = await db
		.select(userColumns)
		.from(users)
		.where(and(eq(users.id, id), eq(users.role, 'doctor'), notExpired()));
	return user ?? null;
}

/**
 * The active real account with this verified email, of any profile. `started` is false for a
 * doctor still in setup, who may not sign in yet.
 */
export async function findActiveUserByEmail(db: Db, email: string) {
	const [user] = await db
		.select({ id: users.id, started: userColumns.started })
		.from(users)
		.where(and(eq(users.email, email.trim().toLowerCase()), eq(users.active, true), isNull(users.testExpiresAt)));
	return user ?? null;
}
