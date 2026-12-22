import { json } from '@sveltejs/kit';
import { createHash, timingSafeEqual } from 'node:crypto';
import { config, getDb } from '#lib/server/config.ts';
import { pruneSignInFailures } from '#lib/server/auth/login-limits.ts';
import { purgeExpiredTestDoctors } from '#lib/server/users.ts';
import type { RequestHandler } from './$types';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Daily cleanup of expired test doctors, and of failed password sign-ins older than a day (they no
 * longer count toward any block), called by Vercel Cron (vercel.json) with
 * "Authorization: Bearer <CRON_SECRET>". It deletes only test doctors whose time is up, and the
 * database refuses to delete anything else. Answers only counts, never record data.
 */
export const GET: RequestHandler = async ({ request }) => {
	if (!config.cronSecret) return json({ error: 'not configured' }, { status: 503 });
	const given = request.headers.get('authorization') ?? '';
	if (!timingSafeEqual(digest(given), digest(`Bearer ${config.cronSecret}`))) {
		return json({ error: 'unauthorized' }, { status: 401 });
	}
	const db = getDb();
	const deleted = await purgeExpiredTestDoctors(db);
	const signInFailuresDeleted = await pruneSignInFailures(db);
	return json({ deleted, signInFailuresDeleted }, { headers: { 'Cache-Control': 'no-store' } });
};
