import type { Cookies } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { config, getDb } from '../config';
import { doctors } from '../db/schema';
import { issueRefreshToken, rotateRefreshToken, signAccessToken, verifyAccessToken } from './tokens';

export const ACCESS_COOKIE = 'fefa_access';
export const REFRESH_COOKIE = 'fefa_refresh';

const baseCookie = { path: '/', httpOnly: true, sameSite: 'lax' } as const;

async function setAccessCookie(cookies: Cookies, doctorId: string) {
	const ttl = config.accessTokenTtlSeconds;
	cookies.set(ACCESS_COOKIE, await signAccessToken(doctorId, config.accessTokenSecret, ttl), {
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
}

/** Signs a doctor in after their identity was verified. */
export async function startSession(cookies: Cookies, doctorId: string) {
	const refresh = await issueRefreshToken(getDb(), doctorId, config.refreshTokenTtlDays);
	await setAccessCookie(cookies, doctorId);
	setRefreshCookie(cookies, refresh);
}

/** Identifies the doctor from the access token, rotating the refresh token when it expired. */
export async function resolveSession(cookies: Cookies): Promise<string | null> {
	const access = cookies.get(ACCESS_COOKIE);
	if (access) {
		const doctorId = await verifyAccessToken(access, config.accessTokenSecret);
		if (doctorId) return doctorId;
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
	await setAccessCookie(cookies, result.doctorId);
	return result.doctorId;
}

export async function findActiveDoctorByEmail(email: string) {
	const [doctor] = await getDb()
		.select({ id: doctors.id })
		.from(doctors)
		.where(and(eq(doctors.email, email.trim().toLowerCase()), eq(doctors.active, true)));
	return doctor ?? null;
}
