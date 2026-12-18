import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { jwtVerify, SignJWT } from 'jose';
import type { Db } from '../db';
import { doctors, refreshTokens } from '../db/schema';

const ISSUER = 'fefa';
const AUDIENCE = 'fefa';

/** Short-lived access token. Holds only the doctor's id and validity claims. */
export async function signAccessToken(doctorId: string, secret: Uint8Array, ttlSeconds: number) {
	return new SignJWT({})
		.setProtectedHeader({ alg: 'HS256' })
		.setSubject(doctorId)
		.setIssuer(ISSUER)
		.setAudience(AUDIENCE)
		.setIssuedAt()
		.setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
		.sign(secret);
}

/** Returns the doctor id of a valid, unexpired access token, or null. */
export async function verifyAccessToken(token: string, secret: Uint8Array): Promise<string | null> {
	try {
		const { payload } = await jwtVerify(token, secret, {
			issuer: ISSUER,
			audience: AUDIENCE,
			algorithms: ['HS256']
		});
		return typeof payload.sub === 'string' ? payload.sub : null;
	} catch {
		return null;
	}
}

function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('base64url');
}

/**
 * A request that arrives with a refresh token rotated moments ago is usually a parallel request
 * from the same browser, not a stolen token. Within this window it is accepted without rotating.
 */
const ROTATION_GRACE_MS = 30_000;

export async function issueRefreshToken(
	db: Db,
	doctorId: string,
	ttlDays: number,
	familyId: string = randomUUID()
): Promise<string> {
	const token = randomBytes(32).toString('base64url');
	await db.insert(refreshTokens).values({
		doctorId,
		familyId,
		tokenHash: hashToken(token),
		expiresAt: new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000)
	});
	return token;
}

export type RotationResult =
	| { kind: 'rotated'; doctorId: string; token: string }
	| { kind: 'grace'; doctorId: string }
	| { kind: 'invalid' };

/**
 * Exchanges a refresh token for a new one. A token that was already rotated (outside the grace
 * window) signals reuse, so every token of its family is revoked.
 */
export async function rotateRefreshToken(db: Db, token: string, ttlDays: number): Promise<RotationResult> {
	return db.transaction(async (tx) => {
		const [row] = await tx
			.select({
				id: refreshTokens.id,
				doctorId: refreshTokens.doctorId,
				familyId: refreshTokens.familyId,
				expiresAt: refreshTokens.expiresAt,
				rotatedAt: refreshTokens.rotatedAt,
				revokedAt: refreshTokens.revokedAt,
				active: doctors.active
			})
			.from(refreshTokens)
			.innerJoin(doctors, eq(doctors.id, refreshTokens.doctorId))
			.where(eq(refreshTokens.tokenHash, hashToken(token)))
			.for('update', { of: refreshTokens });

		if (!row || row.revokedAt || !row.active || row.expiresAt.getTime() <= Date.now()) {
			return { kind: 'invalid' } as const;
		}

		if (row.rotatedAt) {
			if (Date.now() - row.rotatedAt.getTime() <= ROTATION_GRACE_MS) {
				return { kind: 'grace', doctorId: row.doctorId } as const;
			}
			await tx
				.update(refreshTokens)
				.set({ revokedAt: new Date() })
				.where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
			return { kind: 'invalid' } as const;
		}

		await tx.update(refreshTokens).set({ rotatedAt: new Date() }).where(eq(refreshTokens.id, row.id));
		const next = randomBytes(32).toString('base64url');
		await tx.insert(refreshTokens).values({
			doctorId: row.doctorId,
			familyId: row.familyId,
			tokenHash: hashToken(next),
			expiresAt: new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000)
		});
		return { kind: 'rotated', doctorId: row.doctorId, token: next } as const;
	});
}

/** Signs out: revokes the whole family the token belongs to. */
export async function revokeRefreshToken(db: Db, token: string): Promise<void> {
	const [row] = await db
		.select({ familyId: refreshTokens.familyId })
		.from(refreshTokens)
		.where(eq(refreshTokens.tokenHash, hashToken(token)));
	if (!row) return;
	await db
		.update(refreshTokens)
		.set({ revokedAt: new Date() })
		.where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
}
