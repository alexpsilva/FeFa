// Sign-in with email and password (Alex, 2026-12-22), next to Google. No configuration or cookies
// here, so the integration tests can call it directly; the login page starts the session.
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { users } from '../db/schema';
import { recordSignInFailure, signInBlockedUntil } from './login-limits';
import { PASSWORD_MAX, spendVerifyTime, verifyPassword } from './password';

export type PasswordSignIn =
	| { kind: 'ok'; userId: string }
	| { kind: 'blocked'; until: Date }
	/** Right password, but the doctor's practice is still in setup: no sign-in until it is started. */
	| { kind: 'setup' }
	/** Wrong email or password: the answer never says which, nor whether the email has an account. */
	| { kind: 'invalid' };

export async function signInWithPassword(db: Db, emailInput: string, password: string, ip: string): Promise<PasswordSignIn> {
	const email = emailInput.trim().toLowerCase().slice(0, 320);
	if (!email || !password || [...password].length > PASSWORD_MAX) return { kind: 'invalid' };

	const until = await signInBlockedUntil(db, email, ip);
	if (until) return { kind: 'blocked', until };

	// Only an active real account with a password; test doctors never sign in
	const [user] = await db
		.select({ id: users.id, passwordHash: users.passwordHash, startedAt: users.startedAt })
		.from(users)
		.where(and(eq(users.email, email), eq(users.active, true), isNull(users.testExpiresAt)));

	if (user?.passwordHash && (await verifyPassword(user.passwordHash, password))) {
		// Said only after the password was checked, so it tells nothing to someone guessing
		if (!user.startedAt) return { kind: 'setup' };
		return { kind: 'ok', userId: user.id };
	}
	if (!user?.passwordHash) await spendVerifyTime(password);
	await recordSignInFailure(db, email, ip);
	return { kind: 'invalid' };
}
