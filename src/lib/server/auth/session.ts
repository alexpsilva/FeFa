import type { Cookies } from '@sveltejs/kit';
import { config, getDb } from '../config';
import { issueRefreshToken, rotateRefreshToken, signAccessToken, verifyAccessToken } from './tokens';

export const ACCESS_COOKIE = 'fefa_access';
export const REFRESH_COOKIE = 'fefa_refresh';
/** Which doctor an admin is looking at in the read-only "Ver como" mode. Ends with the browser session. */
export const VIEW_AS_COOKIE = 'fefa_ver_como';

const baseCookie = { path: '/', httpOnly: true, sameSite: 'lax' } as const;

async function setAccessCookie(cookies: Cookies, userId: string) {
	const ttl = config.accessTokenTtlSeconds;
	cookies.set(ACCESS_COOKIE, await signAccessToken(userId, config.accessTokenSecret, ttl), {
		...baseCookie,
		maxAge: ttl
	});
}

function setRefreshCookie(cookies: Cookies, token: string) {
	cookies.set(REFRESH_COOKIE, token, { ...baseCookie, maxAge: config.refreshTokenTtlDays * 24 * 60 * 60 });
}

export function clearSession(cookies: Cookies) {
	cookies.delete(ACCESS_COOKIE, { path: '/' });
	cookies.delete(REFRESH_COOKIE, { path: '/' });
	cookies.delete(VIEW_AS_COOKIE, { path: '/' });
}

/** Signs a user in after their identity was verified. */
export async function startSession(cookies: Cookies, userId: string) {
	cookies.delete(VIEW_AS_COOKIE, { path: '/' });
	const refresh = await issueRefreshToken(getDb(), userId, config.refreshTokenTtlDays);
	await setAccessCookie(cookies, userId);
	setRefreshCookie(cookies, refresh);
}

/**
 * Identifies the user from the access token, rotating the refresh token when it expired. This
 * only proves who is asking: whether the account is still active, and its profile, are checked
 * against the database by hooks.server.ts.
 */
export async function resolveSession(cookies: Cookies): Promise<string | null> {
	const access = cookies.get(ACCESS_COOKIE);
	if (access) {
		const userId = await verifyAccessToken(access, config.accessTokenSecret);
		if (userId) return userId;
	}

	const refresh = cookies.get(REFRESH_COOKIE);
	if (!refresh) return null;

	const result = await rotateRefreshToken(getDb(), refresh, config.refreshTokenTtlDays);
	if (result.kind === 'invalid') {
		clearSession(cookies);
		return null;
	}
	if (result.kind === 'rotated') {
		setRefreshCookie(cookies, result.token);
	}
	await setAccessCookie(cookies, result.userId);
	return result.userId;
}

export function setViewAs(cookies: Cookies, doctorId: string) {
	// No maxAge: the cookie ends when the browser closes
	cookies.set(VIEW_AS_COOKIE, doctorId, baseCookie);
}

export function clearViewAs(cookies: Cookies) {
	cookies.delete(VIEW_AS_COOKIE, { path: '/' });
}
