// One-time links to set or reset a password (Alex, 2026-12-22). There is no email service: an
// admin generates the link on the Usuários screen and sends it to the user. The same link sets a
// first password and replaces a forgotten one. Who may get one, checked here on the server:
//   - a real doctor account, active;
//   - the admin's own account (admin accounts are otherwise changed only in the database);
//   - never a test doctor (it never signs in) and never another admin.
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { auditEvents, passwordLinks, users } from '../db/schema';
import { hashPassword } from './password';
import { revokeAllRefreshTokens } from './tokens';

export const PASSWORD_LINK_HOURS = 24;

const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Whether this admin may generate a password link for this account (same rule as createPasswordLink). */
export function mayGetPasswordLink(
	adminId: string,
	user: { id: string; role: string; active: boolean; testExpiresAt: Date | null }
): boolean {
	if (!user.active || user.testExpiresAt !== null) return false;
	return user.role === 'doctor' || user.id === adminId;
}

/**
 * Generates a new link and ends any earlier unused one for the same account. Returns the token,
 * which exists only in this answer (the database keeps its hash), or null when the account may
 * not get a link.
 */
export async function createPasswordLink(
	db: Db,
	adminId: string,
	userId: string
): Promise<{ token: string; expiresAt: Date } | null> {
	return db.transaction(async (tx) => {
		const [user] = await tx
			.select({ id: users.id, role: users.role, active: users.active, testExpiresAt: users.testExpiresAt })
			.from(users)
			.where(eq(users.id, userId))
			.for('update');
		if (!user || !mayGetPasswordLink(adminId, user)) return null;

		await tx
			.update(passwordLinks)
			.set({ expiresAt: sql`now()` })
			.where(and(eq(passwordLinks.userId, userId), isNull(passwordLinks.usedAt), gt(passwordLinks.expiresAt, sql`now()`)));

		const token = randomBytes(32).toString('base64url');
		const [link] = await tx
			.insert(passwordLinks)
			.values({
				userId,
				tokenHash: hashToken(token),
				createdBy: adminId,
				expiresAt: sql`now() + make_interval(hours => ${PASSWORD_LINK_HOURS})`
			})
			.returning({ expiresAt: passwordLinks.expiresAt });
		await tx.insert(auditEvents).values({ actorId: adminId, entity: 'user', entityId: userId, action: 'password_link' });
		return { token, expiresAt: link.expiresAt };
	});
}

const usable = (token: string) =>
	and(
		eq(passwordLinks.tokenHash, hashToken(token)),
		isNull(passwordLinks.usedAt),
		gt(passwordLinks.expiresAt, sql`now()`),
		eq(users.active, true),
		isNull(users.testExpiresAt)
	);

/** The account a link is for, while the link still works. */
export async function findPasswordLink(db: Db, token: string) {
	if (!TOKEN.test(token)) return null;
	const [row] = await db
		.select({ name: users.name, email: users.email, hasPassword: sql<boolean>`${users.passwordHash} is not null` })
		.from(passwordLinks)
		.innerJoin(users, eq(users.id, passwordLinks.userId))
		.where(usable(token));
	return row ?? null;
}

/**
 * Sets the account's password and uses up the link. Every open session of the account ends, so a
 * reset also signs out whoever knew the old password. Returns the account's email, or null when
 * the link no longer works. The password must already have passed passwordProblem.
 */
export async function setPasswordWithLink(db: Db, token: string, password: string): Promise<{ email: string } | null> {
	if (!TOKEN.test(token)) return null;
	const passwordHash = await hashPassword(password);
	return db.transaction(async (tx) => {
		const [row] = await tx
			.select({ linkId: passwordLinks.id, userId: users.id, email: users.email })
			.from(passwordLinks)
			.innerJoin(users, eq(users.id, passwordLinks.userId))
			.where(usable(token))
			.for('update', { of: passwordLinks });
		if (!row || !row.email) return null;
		await tx.update(passwordLinks).set({ usedAt: sql`now()` }).where(eq(passwordLinks.id, row.linkId));
		await tx
			.update(users)
			.set({ passwordHash, passwordSetAt: sql`now()`, updatedAt: sql`now()` })
			.where(eq(users.id, row.userId));
		await revokeAllRefreshTokens(tx, row.userId);
		await tx
			.insert(auditEvents)
			.values({ actorId: row.userId, entity: 'user', entityId: row.userId, action: 'password_set' });
		return { email: row.email };
	});
}
