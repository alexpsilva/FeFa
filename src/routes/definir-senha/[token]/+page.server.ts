import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { passwordProblem } from '#lib/server/auth/password.ts';
import { findPasswordLink, setPasswordWithLink } from '#lib/server/auth/password-links.ts';
import { clearSession } from '#lib/server/auth/session.ts';
import { setFlash } from '#lib/server/flash.ts';
import type { Actions, PageServerLoad } from './$types';

// A public page: whoever has the link may set the password, as long as the link is unused, not
// expired and its account is still active. The token only ever travels in this address.
const GONE = 'Este link não funciona mais: ele já foi usado, expirou ou foi trocado por um novo. Peça um novo link ao administrador.';

export const load: PageServerLoad = async ({ params }) => {
	const link = await findPasswordLink(getDb(), params.token);
	if (!link) error(410, GONE);
	return { name: link.name, email: link.email, hasPassword: link.hasPassword };
};

export const actions: Actions = {
	default: async ({ params, request, cookies }) => {
		const form = await request.formData();
		const password = String(form.get('password') ?? '');
		const problem = passwordProblem(password, String(form.get('confirmation') ?? ''));
		if (problem) return fail(400, { error: problem });
		const result = await setPasswordWithLink(getDb(), params.token, password);
		if (!result) error(410, GONE);
		// Every session of the account ended; this browser starts clean too
		clearSession(cookies);
		setFlash(cookies, 'Senha definida. Entre com o seu e-mail e a nova senha.');
		redirect(303, '/login');
	}
};
