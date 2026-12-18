import { fail, redirect } from '@sveltejs/kit';
import { config } from '#lib/server/config.ts';
import { verifyGoogleCredential } from '#lib/server/auth/google.ts';
import { findActiveDoctorByEmail, startSession } from '#lib/server/auth/session.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only same-site paths are allowed after sign-in. */
function safeNext(value: FormDataEntryValue | string | null): string {
	const next = typeof value === 'string' ? value : '';
	return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/pacientes';
}

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.doctorId) redirect(303, safeNext(url.searchParams.get('next')));
	return {
		googleClientId: config.googleClientId,
		devLogin: config.devLoginEnabled,
		next: safeNext(url.searchParams.get('next'))
	};
};

const NOT_ALLOWED =
	'Esta conta não tem acesso ao FeFa. Se você é médico e recebeu um convite, entre com o e-mail convidado.';

export const actions: Actions = {
	google: async ({ request, cookies }) => {
		const form = await request.formData();
		const credential = form.get('credential');
		if (typeof credential !== 'string' || !credential) {
			return fail(400, { error: 'Não foi possível entrar com o Google. Tente de novo.' });
		}
		const email = await verifyGoogleCredential(credential, config.googleClientId);
		if (!email) return fail(401, { error: 'Não foi possível confirmar a sua conta Google. Tente de novo.' });
		const doctor = await findActiveDoctorByEmail(email);
		if (!doctor) return fail(403, { error: NOT_ALLOWED });
		await startSession(cookies, doctor.id);
		redirect(303, safeNext(form.get('next')));
	},

	dev: async ({ request, cookies }) => {
		if (!config.devLoginEnabled) return fail(404, { error: 'Indisponível.' });
		const form = await request.formData();
		const email = form.get('email');
		if (typeof email !== 'string' || !email.trim()) return fail(400, { error: 'Informe o e-mail.' });
		const doctor = await findActiveDoctorByEmail(email);
		if (!doctor) return fail(403, { error: NOT_ALLOWED });
		await startSession(cookies, doctor.id);
		redirect(303, safeNext(form.get('next')));
	}
};
