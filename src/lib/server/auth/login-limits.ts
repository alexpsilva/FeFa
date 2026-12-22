// Limits on password guessing (Alex, 2026-12-22): after 5 wrong passwords for one email within
// 15 minutes, password sign-in for that email is refused for 15 minutes; Google sign-in keeps
// working. One network address gets 20 failures in 15 minutes, across emails. Refused attempts
// are not counted, so the block ends 15 minutes after the failure that started it and nobody can
// keep an account locked for longer. Only sign-in attempts touch this table: page loads never do.
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { loginFailures } from '../db/schema';

export const EMAIL_FAILURES = 5;
export const IP_FAILURES = 20;
export const WINDOW_MS = 15 * 60 * 1000;
export const BLOCK_MS = 15 * 60 * 1000;

async function blockedBy(db: Db, column: typeof loginFailures.email | typeof loginFailures.ip, value: string, limit: number, now: number) {
	const rows = await db
		.select({ at: loginFailures.at })
		.from(loginFailures)
		.where(and(eq(column, value), sql`${loginFailures.at} > now() - make_interval(secs => ${(WINDOW_MS + BLOCK_MS) / 1000})`))
		.orderBy(desc(loginFailures.at))
		.limit(limit);
	if (rows.length < limit) return null;
	const newest = rows[0].at.getTime();
	const oldest = rows[limit - 1].at.getTime();
	if (newest - oldest > WINDOW_MS) return null;
	const until = newest + BLOCK_MS;
	return until > now ? new Date(until) : null;
}

/** When password sign-in opens again for this email or address, or null if it is open now. */
export async function signInBlockedUntil(db: Db, email: string, ip: string, now = Date.now()): Promise<Date | null> {
	const [byEmail, byIp] = await Promise.all([
		blockedBy(db, loginFailures.email, email, EMAIL_FAILURES, now),
		blockedBy(db, loginFailures.ip, ip, IP_FAILURES, now)
	]);
	if (byEmail && byIp) return byEmail > byIp ? byEmail : byIp;
	return byEmail ?? byIp;
}

export async function recordSignInFailure(db: Db, email: string, ip: string): Promise<void> {
	await db.insert(loginFailures).values({ email, ip: ip.slice(0, 100) });
}

/** The daily cleanup: failures older than a day no longer count for anything. */
export async function pruneSignInFailures(db: Db): Promise<number> {
	const deleted = await db
		.delete(loginFailures)
		.where(lt(loginFailures.at, sql`now() - interval '1 day'`))
		.returning({ id: loginFailures.id });
	return deleted.length;
}
