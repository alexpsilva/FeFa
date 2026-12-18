import { redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { REFRESH_COOKIE, clearSession } from '#lib/server/auth/session.ts';
import { revokeRefreshToken } from '#lib/server/auth/tokens.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
	const refresh = cookies.get(REFRESH_COOKIE);
	if (refresh) await revokeRefreshToken(getDb(), refresh);
	clearSession(cookies);
	redirect(303, '/login');
};
