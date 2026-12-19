import { takeFlash } from '#lib/server/flash.ts';
import type { LayoutServerLoad } from './$types';

// hooks.server.ts already required an active admin for this request and for every form action
// under this layout. This only passes display data on.
export const load: LayoutServerLoad = ({ locals, cookies }) => ({
	admin: { name: locals.user!.name, email: locals.user!.email },
	flash: takeFlash(cookies)
});
