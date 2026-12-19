import { fail, redirect } from '@sveltejs/kit';
import { config, getDb } from '#lib/server/config.ts';
import { verifyGoogleCredential } from '#lib/server/auth/google.ts';
import { findActiveUserByEmail } from '#lib/server/auth/accounts.ts';
import { startSession } from '#lib/server/auth/session.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only same-site paths are allowed after sign-in. */
function safeNext(value: FormDataEntryValue | string | null): string {
	const next = typeof value === 'string' ? value : '';
	return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/';
}

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.userId) redirect(303, safeNext(url.searchParams.get('next')));
	return {
		googleClientId: config.googleClientId,
		next: safeNext(url.searchParams.get('next'))
	};
};

const NOT_ALLOWED =
	'Esta conta não tem acesso ao FeFa. Se você recebeu um convite, entre com o e-mail convidado.';

// Google is the only way to sign in, in every environment: there is no other sign-in path to
// forget about. Tests create their sessions directly in the test database instead.
export const actions: Actions = {
	google: async ({ request, cookies }) => {
		const form = await request.formData();
		const credential = form.get('credential');
		if (typeof credential !== 'string' || !credential) {
			return fail(400, { error: 'Não foi possível entrar com o Google. Tente de novo.' });
		}
		const email = await verifyGoogleCredential(credential, config.googleClientId);
		if (!email) return fail(401, { error: 'Não foi possível confirmar a sua conta Google. Tente de novo.' });
		const user = await findActiveUserByEmail(getDb(), email);
		if (!user) return fail(403, { error: NOT_ALLOWED });
		await startSession(cookies, user.id);
		redirect(303, safeNext(form.get('next')));
	}
};
