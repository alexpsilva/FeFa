import { takeFlash } from '#lib/server/flash.ts';
import type { LayoutServerLoad } from './$types';

// hooks.server.ts already checked the session, the account and the profile for this request
// (and for every form action, which skips layout loads). This only passes display data on.
export const load: LayoutServerLoad = ({ locals, cookies }) => {
	const viewAs = locals.viewAs;
	const doctor = viewAs ? viewAs.doctor : locals.user!;
	return {
		doctor: { name: doctor.name, email: doctor.email },
		viewAs: viewAs
			? { id: viewAs.doctor.id, name: viewAs.doctor.name, canWrite: viewAs.canWrite, expiresAt: viewAs.doctor.testExpiresAt }
			: null,
		/** False in read-only "Ver como": the page hides its save buttons (the server refuses writes anyway). */
		canWrite: !viewAs || viewAs.canWrite,
		// Read-only "Ver como" saves nothing: it shows only its refusals and leaves the admin's own
		// confirmations for later
		flash: takeFlash(cookies, viewAs && !viewAs.canWrite ? 'error' : undefined)
	};
};
