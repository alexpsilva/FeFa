import type { Cookies } from '@sveltejs/kit';

const FLASH_COOKIE = 'fefa_flash';

export type FlashKind = 'success' | 'error';
export type FlashMessage = { kind: FlashKind; message: string };

/**
 * A one-time message shown on the next page: a confirmation in green ("Paciente salvo.") or, for
 * an expected refusal, an explanation in red ("Modo somente leitura…").
 */
export function setFlash(cookies: Cookies, message: string, kind: FlashKind = 'success') {
	cookies.set(FLASH_COOKIE, encodeURIComponent(JSON.stringify({ kind, message })), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 60
	});
}

function read(value: string): FlashMessage | null {
	try {
		const parsed = JSON.parse(decodeURIComponent(value));
		if (typeof parsed?.message !== 'string') return null;
		return { kind: parsed.kind === 'error' ? 'error' : 'success', message: parsed.message };
	} catch {
		return null;
	}
}

/**
 * Takes the waiting message, if any. With `only`, a message of another kind is left for a later
 * page (the admin's own confirmations wait while the read-only "Ver como" shows only refusals).
 */
export function takeFlash(cookies: Cookies, only?: FlashKind): FlashMessage | null {
	const value = cookies.get(FLASH_COOKIE);
	if (!value) return null;
	const flash = read(value);
	if (flash && only && flash.kind !== only) return null;
	cookies.delete(FLASH_COOKIE, { path: '/' });
	return flash;
}
