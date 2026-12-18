import type { Cookies } from '@sveltejs/kit';

const FLASH_COOKIE = 'fefa_flash';

/** A one-time confirmation message shown on the next page (for example "Paciente salvo."). */
export function setFlash(cookies: Cookies, message: string) {
	cookies.set(FLASH_COOKIE, encodeURIComponent(message), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 60
	});
}

export function takeFlash(cookies: Cookies): string | null {
	const value = cookies.get(FLASH_COOKIE);
	if (!value) return null;
	cookies.delete(FLASH_COOKIE, { path: '/' });
	try {
		return decodeURIComponent(value);
	} catch {
		return null;
	}
}
