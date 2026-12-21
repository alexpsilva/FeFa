import {
	ACCESS_TOKEN_SECRET,
	ACCESS_TOKEN_TTL_SECONDS,
	CRON_SECRET,
	DATABASE_URL,
	GOOGLE_CLIENT_ID,
	REFRESH_TOKEN_TTL_DAYS,
	VERCEL_ENV
} from '$app/env/private';
import { connect, type Db } from './db';

function required(name: string, value: string, check: (v: string) => boolean, rule: string): string {
	if (!check(value)) throw new Error(`${name} ${rule}. See .env.example.`);
	return value;
}

let secret: Uint8Array | undefined;

export const config = {
	get accessTokenSecret(): Uint8Array {
		secret ??= new TextEncoder().encode(
			required('ACCESS_TOKEN_SECRET', ACCESS_TOKEN_SECRET, (v) => v.length >= 32, 'must have at least 32 characters')
		);
		return secret;
	},
	accessTokenTtlSeconds: ACCESS_TOKEN_TTL_SECONDS,
	refreshTokenTtlDays: REFRESH_TOKEN_TTL_DAYS,
	googleClientId: GOOGLE_CLIENT_ID,
	/** Empty, or too short to be safe, turns the cleanup endpoint off. */
	cronSecret: CRON_SECRET.length >= 16 ? CRON_SECRET : ''
};

let pool: ReturnType<typeof connect> | undefined;

export function getDb(): Db {
	// On Vercel each function instance serves one request at a time, so a small pool is enough
	pool ??= connect(required('DATABASE_URL', DATABASE_URL, Boolean, 'is required'), { max: VERCEL_ENV ? 2 : 10 });
	return pool.db;
}
