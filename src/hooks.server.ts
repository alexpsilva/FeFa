import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { resolveSession } from '#lib/server/auth/session.ts';

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.doctorId = await resolveSession(event.cookies);

	// Every page and form action under (app) requires a signed-in doctor. Checking here, rather
	// than in a layout, also covers form actions, which do not run layout loads.
	if (event.route.id?.startsWith('/(app)') && !event.locals.doctorId) {
		const next = event.url.pathname + event.url.search;
		redirect(303, `/login?next=${encodeURIComponent(next)}`);
	}

	const response = await resolve(event);
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'no-referrer');
	if (event.route.id?.startsWith('/(app)')) {
		// Clinical pages must not be stored by the browser or shared caches
		response.headers.set('Cache-Control', 'no-store');
	}
	return response;
};
