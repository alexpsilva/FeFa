// Every request passes here first. All access control happens on the server, in this order:
//   1. Who is asking: the access token (or a refresh token) identifies the user.
//   2. Is the account still active, and what is its profile: read from the database on every
//      request to a protected page or form, never taken from the token or from the browser.
//   3. What this request may touch: doctors use their own records; admins use the Usuários
//      screens, and a doctor's records only in the read-only "Ver como" mode, where every write
//      is refused here, before any form action runs, and every page opened is recorded.
// Record queries then filter by locals.doctorId (see src/lib/server/records.ts).
import { error, json, redirect, type RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { getDb } from '#lib/server/config.ts';
import { findActiveUser, findDoctor } from '#lib/server/auth/accounts.ts';
import { clearSession, clearViewAs, resolveSession, VIEW_AS_COOKIE } from '#lib/server/auth/session.ts';
import { logAdminAccess } from '#lib/server/users.ts';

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

const isRead = (event: RequestEvent) => event.request.method === 'GET' || event.request.method === 'HEAD';

function toLogin(event: RequestEvent): never {
	const next = event.url.pathname + event.url.search;
	redirect(303, `/login?next=${encodeURIComponent(next)}`);
}

/**
 * Refuses a write in "Ver como". A form sent by JavaScript (use:enhance) gets an action result,
 * so the page shows the message; any other request gets the error page.
 */
function refuseWrite(event: RequestEvent): Response {
	if (event.request.headers.get('x-sveltekit-action') === 'true') {
		return json({ type: 'error', status: 403, error: { message: READ_ONLY } }, { status: 403 });
	}
	error(403, READ_ONLY);
}

async function authorize(event: RequestEvent): Promise<Response | void> {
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
		return;
	}
	if (user.role !== 'admin') error(404, NOT_FOUND);

	// An admin owns no records: clinical pages only exist for them in "Ver como"
	const doctor = viewAsId ? await findDoctor(db, viewAsId) : null;
	if (!doctor) {
		if (viewAsId) clearViewAs(cookies);
		if (isRead(event)) redirect(303, '/usuarios');
		error(404, NOT_FOUND);
	}
	if (!isRead(event)) return refuseWrite(event);

	locals.doctorId = doctor.id;
	locals.viewAs = { doctor };
	if (event.route.id !== MEDICATION_SUGGESTIONS) {
		await logAdminAccess(db, user.id, doctor.id, event.url.pathname + event.url.search);
	}
}

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.userId = await resolveSession(event.cookies);
	event.locals.user = null;
	event.locals.doctorId = null;
	event.locals.viewAs = null;

	const refused = await authorize(event);
	const response = refused ?? (await resolve(event));

	// Only the admin's own "Ver como" screen may show these pages in a frame
	response.headers.set('X-Frame-Options', event.locals.viewAs ? 'SAMEORIGIN' : 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	// No address goes to other sites, but same-site requests keep it: with "no-referrer", browsers
	// send "Origin: null" on plain form posts, and SvelteKit then refuses them as cross-site.
	response.headers.set('Referrer-Policy', 'same-origin');
	const area = areaOf(event.route.id);
	if (area === 'clinical' || area === 'admin') {
		// Clinical and account pages must not be stored by the browser or shared caches
		response.headers.set('Cache-Control', 'no-store');
	}
	return response;
};
