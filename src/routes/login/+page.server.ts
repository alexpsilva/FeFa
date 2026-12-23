import { fail, redirect } from '@sveltejs/kit';
import { config, getDb } from '#lib/server/config.ts';
import { verifyGoogleCredential } from '#lib/server/auth/google.ts';
import { findActiveUserByEmail } from '#lib/server/auth/accounts.ts';
import { signInWithPassword } from '#lib/server/auth/password-login.ts';
import { startSession } from '#lib/server/auth/session.ts';
import { takeFlash } from '#lib/server/flash.ts';
import { formatTime } from '#lib/format.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only same-site paths are allowed after sign-in. */
function safeNext(value: FormDataEntryValue | string | null): string {
	const next = typeof value === 'string' ? value : '';
	return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/';
}

export const load: PageServerLoad = ({ locals, url, cookies }) => {
	if (locals.userId) redirect(303, safeNext(url.searchParams.get('next')));
	return {
		googleClientId: config.googleClientId,
		next: safeNext(url.searchParams.get('next')),
		flash: takeFlash(cookies)
	};
};

const NOT_ALLOWED =
	'Esta conta não tem acesso ao FeFa. Se você recebeu um convite, entre com o e-mail convidado.';

const WRONG_PASSWORD = 'E-mail ou senha incorretos.';

const IN_SETUP =
	'Seu consultório ainda está sendo preparado no FeFa. Você poderá entrar assim que ele for iniciado.';

// Two ways to sign in, the same in every environment (production included): Google, and email
// with a password set through a link an admin generated (Alex, 2026-12-22). There is no other
// sign-in path to forget about.
export const actions: Actions = {
	senha: async ({ request, cookies, getClientAddress }) => {
		const form = await request.formData();
		const email = String(form.get('email') ?? '');
		const password = String(form.get('password') ?? '');
		const result = await signInWithPassword(getDb(), email, password, getClientAddress());
		if (result.kind === 'blocked') {
			return fail(429, {
				email,
				error: `Muitas tentativas com senha errada. Tente de novo a partir das ${formatTime(result.until)}, ou entre com o Google.`
			});
		}
		if (result.kind === 'invalid') return fail(401, { email, error: WRONG_PASSWORD });
		if (result.kind === 'setup') return fail(403, { email, error: IN_SETUP });
		await startSession(cookies, result.userId);
		redirect(303, safeNext(form.get('next')));
	},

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
		if (!user.started) return fail(403, { error: IN_SETUP });
		await startSession(cookies, user.id);
		redirect(303, safeNext(form.get('next')));
	}
};
