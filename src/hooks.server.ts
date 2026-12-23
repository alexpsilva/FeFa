// Every request passes here first. All access control happens on the server, in this order:
//   1. Who is asking: the access token (or a refresh token) identifies the user.
//   2. Is the account still active, and what is its profile: read from the database on every
//      request to a protected page or form, never taken from the token or from the browser.
//   3. What this request may touch: doctors use their own records; admins use the Usuários
//      screens, and a doctor's records only through the admin's "Ver como" cookie: read-only for
//      a real doctor (every write is refused here, before any form action runs), and with full
//      doctor permissions for a test doctor ("Entrar como"). Every page opened and every write
//      in these modes is recorded.
//   4. A doctor without CRM, CRM state and office address gets only "Meus dados" until they are
//      filled in: every other clinical page and form is refused here (Alex, 2026-12-23).
//   5. A doctor in setup (before "Iniciar consultório") cannot sign in at all, and a test doctor
//      in setup cannot be used with "Entrar como"; the admin may still look at what was
//      imported with "Ver como" (Alex, 2026-12-23).
// Record queries then filter by locals.doctorId (see src/lib/server/records.ts).
import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { getDb } from '#lib/server/config.ts';
import { findActiveUser, findDoctor, type SessionUser } from '#lib/server/auth/accounts.ts';
import { clearSession, clearViewAs, resolveSession, VIEW_AS_COOKIE } from '#lib/server/auth/session.ts';
import { setFlash } from '#lib/server/flash.ts';

type Area = 'clinical' | 'admin' | 'home' | 'public';

function areaOf(routeId: string | null): Area {
	if (!routeId) return 'public';
	if (routeId.startsWith('/(app)')) return 'clinical';
	if (routeId.startsWith('/(admin)')) return 'admin';
	if (routeId === '/') return 'home';
	return 'public';
}

const MEDICATION_SUGGESTIONS = '/(app)/medicamentos';
const READ_ONLY = 'Modo somente leitura: no "Ver como" nada pode ser gravado.';
const NOT_FOUND = 'Não encontramos esta página.';
const PROFILE_PAGE = '/(app)/meus-dados';
const PROFILE_NEEDED = 'Antes de usar o FeFa, preencha seus dados profissionais. Eles saem na receita impressa.';
const GONE = 'Este médico não está mais disponível. Se era um médico de teste, ele expirou ou foi excluído. Volte para Usuários.';

// PDFs the page prints from a hidden frame of its own (same site only)
const PRINTABLE = new Set(['/(app)/pacientes/[patientId]/receitas/[issuedId]', '/(app)/modelo-receita/exemplo']);

const isRead = (event: RequestEvent) => event.request.method === 'GET' || event.request.method === 'HEAD';

function toLogin(event: RequestEvent): never {
	const next = event.url.pathname + event.url.search;
	redirect(303, `/login?next=${encodeURIComponent(next)}`);
}

/**
 * Refuses a write in "Ver como". The refusal is expected, so it is not an error page: the admin
 * goes back to the page they were on and sees the reason in a red message (Alex, 2026-12-21).
 * Nothing runs: the form action never starts.
 */
function refuseWrite(event: RequestEvent): never {
	setFlash(event.cookies, READ_ONLY, 'error');
	// SvelteKit answers a form sent by JavaScript (use:enhance) with a redirect action result
	redirect(303, backTo(event));
}

/**
 * A doctor without the professional data a prescription needs gets only "Meus dados". A page goes
 * there; a form sent from elsewhere is refused before its action runs, and goes there too.
 */
function requireProfile(event: RequestEvent, doctor: SessionUser): void {
	if (doctor.profileComplete || event.route.id === PROFILE_PAGE) return;
	if (!isRead(event)) setFlash(event.cookies, PROFILE_NEEDED, 'error');
	redirect(303, '/meus-dados');
}

/** The page a refused form came from, if it is one of FeFa's own clinical pages; else that form's own page. */
function backTo(event: RequestEvent): string {
	const referer = event.request.headers.get('referer');
	if (referer) {
		try {
			const from = new URL(referer);
			if (from.origin === event.url.origin && !from.pathname.startsWith('/usuarios')) return from.pathname + from.search;
		} catch {
			// not an address: use the form's page
		}
	}
	return event.url.pathname;
}

async function authorize(event: RequestEvent): Promise<void> {
	const { locals, cookies } = event;
	const area = areaOf(event.route.id);
	if (area === 'public') return;
	if (!locals.userId) toLogin(event);

	const viewAsId = cookies.get(VIEW_AS_COOKIE);

	// Medication suggestions are a read that runs while the doctor types. Outside "Ver como" they
	// skip the account lookup here: the search query itself only returns rows for an active
	// doctor account (searchMedications), so a deactivated user gets nothing and no read pays an
	// extra query.
	if (event.route.id === MEDICATION_SUGGESTIONS && !viewAsId && isRead(event)) {
		locals.doctorId = locals.userId;
		return;
	}

	const db = getDb();
	const user = await findActiveUser(db, locals.userId);
	if (!user) {
		// Deactivated or removed: the session ends now, whatever the token says
		clearSession(cookies);
		toLogin(event);
	}
	locals.user = user;

	if (area === 'admin') {
		if (user.role !== 'admin') error(404, NOT_FOUND);
		return;
	}
	if (area !== 'clinical') return;

	if (user.role === 'doctor') {
		locals.doctorId = user.id;
		requireProfile(event, user);
		return;
	}
	if (user.role !== 'admin') error(404, NOT_FOUND);

	// An admin owns no records: clinical pages only exist for them in "Ver como"
	if (!viewAsId) {
		if (isRead(event)) redirect(303, '/usuarios');
		error(404, NOT_FOUND);
	}
	const doctor = await findDoctor(db, viewAsId);
	if (!doctor) {
		// The doctor is gone: most often a test doctor that expired or was deleted
		clearViewAs(cookies);
		error(410, GONE);
	}
	// Only a started test doctor may be changed ("Entrar como"); a real doctor, and any doctor
	// still in setup, is read-only
	const canWrite = doctor.testExpiresAt !== null && doctor.started;
	if (!canWrite && !isRead(event)) refuseWrite(event);

	locals.doctorId = doctor.id;
	locals.viewAs = { doctor, canWrite };
	// "Ver como" shows exactly what the doctor sees: "Meus dados" until it is filled in. A doctor in
	// setup sees nothing yet (no sign-in), and the doctor fills in "Meus dados" after the start, so
	// in setup the admin looks at the imported records directly.
	if (doctor.started) requireProfile(event, doctor);
}

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.userId = await resolveSession(event.cookies);
	event.locals.user = null;
	event.locals.doctorId = null;
	event.locals.viewAs = null;

	await authorize(event);
	const response = await resolve(event);

	// Only the admin's own "Ver como" screen may show these pages in a frame, and FeFa's own pages
	// may frame a prescription PDF to print it
	const framable = event.locals.viewAs || PRINTABLE.has(event.route.id ?? '');
	response.headers.set('X-Frame-Options', framable ? 'SAMEORIGIN' : 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	// No address goes to other sites, but same-site requests keep it: with "no-referrer", browsers
	// send "Origin: null" on plain form posts, and SvelteKit then refuses them as cross-site.
	response.headers.set('Referrer-Policy', 'same-origin');
	const area = areaOf(event.route.id);
	// The set-password page carries its one-time token in the address: never stored either
	if (area === 'clinical' || area === 'admin' || event.route.id === '/definir-senha/[token]') {
		// Clinical and account pages must not be stored by the browser or shared caches
		response.headers.set('Cache-Control', 'no-store');
	}
	return response;
};
