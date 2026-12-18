import { dev } from '$app/env';
import {
	ACCESS_TOKEN_SECRET,
	ACCESS_TOKEN_TTL_SECONDS,
	ALLOW_DEV_LOGIN_IN_BUILD,
	DATABASE_URL,
	DEV_LOGIN,
	FEFA_ENV,
	GOOGLE_CLIENT_ID,
	REFRESH_TOKEN_TTL_DAYS,
	VERCEL_ENV
} from '$app/env/private';
import { connect, type Db } from './db';

export const config = {
	accessTokenSecret: new TextEncoder().encode(ACCESS_TOKEN_SECRET),
	accessTokenTtlSeconds: ACCESS_TOKEN_TTL_SECONDS,
	refreshTokenTtlDays: REFRESH_TOKEN_TTL_DAYS,
	googleClientId: GOOGLE_CLIENT_ID,
	/**
	 * Sign-in by email without Google, for local work and automated tests. It only signs in to
	 * existing, active doctor accounts. Off unless DEV_LOGIN=true, and in a built app it also needs
	 * ALLOW_DEV_LOGIN_IN_BUILD=true. Never enabled on a production deployment.
	 */
	devLoginEnabled:
		DEV_LOGIN === 'true' &&
		VERCEL_ENV !== 'production' &&
		FEFA_ENV !== 'production' &&
		(dev || ALLOW_DEV_LOGIN_IN_BUILD === 'true')
};

let pool: ReturnType<typeof connect> | undefined;

export function getDb(): Db {
	// On Vercel each function instance serves one request at a time, so a small pool is enough
	pool ??= connect(DATABASE_URL, { max: VERCEL_ENV ? 2 : 10 });
	return pool.db;
}
