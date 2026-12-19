// Account lookups used to authorize requests. No configuration or cookies here, so the
// integration tests can call them directly.
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { users, type UserRole } from '../db/schema';

export type SessionUser = { id: string; name: string; email: string; role: UserRole };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const userColumns = { id: users.id, name: users.name, email: users.email, role: users.role };

/** The account behind a session, only while it is active. One lookup by primary key. */
export async function findActiveUser(db: Db, id: string): Promise<SessionUser | null> {
	if (!UUID.test(id)) return null;
	const [user] = await db
		.select(userColumns)
		.from(users)
		.where(and(eq(users.id, id), eq(users.active, true)));
	return user ?? null;
}

/** A doctor account, active or not, for the admin's read-only "Ver como" mode. */
export async function findDoctor(db: Db, id: string): Promise<SessionUser | null> {
	if (!UUID.test(id)) return null;
	const [user] = await db
		.select(userColumns)
		.from(users)
		.where(and(eq(users.id, id), eq(users.role, 'doctor')));
	return user ?? null;
}

/** The active account with this verified email, of any profile. */
export async function findActiveUserByEmail(db: Db, email: string) {
	const [user] = await db
		.select({ id: users.id })
		.from(users)
		.where(and(eq(users.email, email.trim().toLowerCase()), eq(users.active, true)));
	return user ?? null;
}
