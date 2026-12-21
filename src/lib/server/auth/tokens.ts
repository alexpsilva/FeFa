import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { jwtVerify, SignJWT } from 'jose';
import type { Db } from '../db';
import { refreshTokens, users } from '../db/schema';

const ISSUER = 'fefa';
const AUDIENCE = 'fefa';

/**
 * Short-lived access token. Holds only the user's id and validity claims: the profile and whether
 * the account is active are always read from the database, never from the token.
 */
export async function signAccessToken(userId: string, secret: Uint8Array, ttlSeconds: number) {
	return new SignJWT({})
		.setProtectedHeader({ alg: 'HS256' })
		.setSubject(userId)
		.setIssuer(ISSUER)
		.setAudience(AUDIENCE)
		.setIssuedAt()
		.setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
		.sign(secret);
}

/** Returns the user id of a valid, unexpired access token, or null. */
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
	userId: string,
	ttlDays: number,
	familyId: string = randomUUID()
): Promise<string> {
	const token = randomBytes(32).toString('base64url');
	await db.insert(refreshTokens).values({
		userId,
		familyId,
		tokenHash: hashToken(token),
		expiresAt: new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000)
	});
	return token;
}

export type RotationResult =
	| { kind: 'rotated'; userId: string; token: string }
	| { kind: 'grace'; userId: string }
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
				userId: refreshTokens.userId,
				familyId: refreshTokens.familyId,
				expiresAt: refreshTokens.expiresAt,
				rotatedAt: refreshTokens.rotatedAt,
				revokedAt: refreshTokens.revokedAt,
				active: users.active,
				testExpiresAt: users.testExpiresAt
			})
			.from(refreshTokens)
			.innerJoin(users, eq(users.id, refreshTokens.userId))
			.where(eq(refreshTokens.tokenHash, hashToken(token)))
			.for('update', { of: refreshTokens });

		if (!row || row.revokedAt || !row.active || row.testExpiresAt || row.expiresAt.getTime() <= Date.now()) {
			return { kind: 'invalid' } as const;
		}

		if (row.rotatedAt) {
			if (Date.now() - row.rotatedAt.getTime() <= ROTATION_GRACE_MS) {
				return { kind: 'grace', userId: row.userId } as const;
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
			userId: row.userId,
			familyId: row.familyId,
			tokenHash: hashToken(next),
			expiresAt: new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000)
		});
		return { kind: 'rotated', userId: row.userId, token: next } as const;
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

/** Ends every open session of a user, for example when an admin deactivates the account. */
export async function revokeAllRefreshTokens(db: Pick<Db, 'update'>, userId: string): Promise<void> {
	await db
		.update(refreshTokens)
		.set({ revokedAt: new Date() })
		.where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}
