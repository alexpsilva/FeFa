import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, isNotNull } from 'drizzle-orm';
import { doctors, refreshTokens } from '../../src/lib/server/db/schema';
import {
	issueRefreshToken,
	revokeRefreshToken,
	rotateRefreshToken,
	signAccessToken,
	verifyAccessToken
} from '../../src/lib/server/auth/tokens';
import { createDoctor, openTestDb, truncateAll } from './helpers';

const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

const secret = new TextEncoder().encode('integration-test-secret-integration-test-secret');

describe('access tokens', () => {
	it('round-trips the doctor id and rejects a wrong secret or an expired token', async () => {
		const token = await signAccessToken('doctor-id', secret, 60);
		expect(await verifyAccessToken(token, secret)).toBe('doctor-id');
		expect(await verifyAccessToken(token, new TextEncoder().encode('another-secret-another-secret-another'))).toBeNull();
		expect(await verifyAccessToken(await signAccessToken('doctor-id', secret, -10), secret)).toBeNull();
		expect(await verifyAccessToken('not-a-token', secret)).toBeNull();
	});
});

describe('refresh tokens', () => {
	it('rotates, accepts a parallel request in the grace window and stores only hashes', async () => {
		const doctor = await createDoctor(db);
		const first = await issueRefreshToken(db, doctor.id, 30);
		const rotated = await rotateRefreshToken(db, first, 30);
		expect(rotated).toMatchObject({ kind: 'rotated', doctorId: doctor.id });
		expect(await rotateRefreshToken(db, first, 30)).toEqual({ kind: 'grace', doctorId: doctor.id });

		const rows = await db.select().from(refreshTokens);
		expect(rows).toHaveLength(2);
		expect(rows.every((r) => r.tokenHash !== first)).toBe(true);
	});

	it('revokes the whole family when a rotated token is reused after the grace window', async () => {
		const doctor = await createDoctor(db);
		const first = await issueRefreshToken(db, doctor.id, 30);
		const rotated = await rotateRefreshToken(db, first, 30);
		if (rotated.kind !== 'rotated') throw new Error('expected rotation');
		// Pretend the rotation happened a minute ago, outside the grace window
		await db.update(refreshTokens).set({ rotatedAt: new Date(Date.now() - 60_000) }).where(isNotNull(refreshTokens.rotatedAt));

		expect(await rotateRefreshToken(db, first, 30)).toEqual({ kind: 'invalid' });
		// The newer token from the same sign-in stopped working too
		expect(await rotateRefreshToken(db, rotated.token, 30)).toEqual({ kind: 'invalid' });
	});

	it('rejects expired tokens, revoked tokens and inactive doctors', async () => {
		const doctor = await createDoctor(db);
		const expired = await issueRefreshToken(db, doctor.id, -1);
		expect(await rotateRefreshToken(db, expired, 30)).toEqual({ kind: 'invalid' });

		const signedOut = await issueRefreshToken(db, doctor.id, 30);
		await revokeRefreshToken(db, signedOut);
		expect(await rotateRefreshToken(db, signedOut, 30)).toEqual({ kind: 'invalid' });

		const active = await issueRefreshToken(db, doctor.id, 30);
		await db.update(doctors).set({ active: false }).where(eq(doctors.id, doctor.id));
		expect(await rotateRefreshToken(db, active, 30)).toEqual({ kind: 'invalid' });
		expect(await rotateRefreshToken(db, 'unknown', 30)).toEqual({ kind: 'invalid' });
	});
});
