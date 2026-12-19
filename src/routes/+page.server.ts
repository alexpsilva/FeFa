import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** The start page for each profile. hooks.server.ts already required an active session here. */
export const load: PageServerLoad = ({ locals }) => redirect(307, locals.user?.role === 'admin' ? '/usuarios' : '/pacientes');
