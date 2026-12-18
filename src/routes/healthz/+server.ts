import { json } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import { getDb } from '#lib/server/config.ts';
import type { RequestHandler } from './$types';

/**
 * Health check for deploys and uptime monitors: answers 200 when the app runs and the database
 * answers, 503 otherwise. It reveals no record data and needs no sign-in.
 */
export const GET: RequestHandler = async () => {
	try {
		const rows = await getDb().execute(sql`select count(*)::int as migrations from drizzle.__drizzle_migrations`);
		const migrations = (rows[0] as { migrations: number } | undefined)?.migrations ?? 0;
		return json({ ok: true, migrations }, { headers: { 'cache-control': 'no-store' } });
	} catch {
		return json({ ok: false }, { status: 503, headers: { 'cache-control': 'no-store' } });
	}
};
