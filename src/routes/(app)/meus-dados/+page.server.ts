import { error, fail, redirect } from '@sveltejs/kit';
import { isProfileComplete } from '#lib/doctorProfile.ts';
import { formatPhone } from '#lib/format.ts';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import { parseProfileForm, profileFormValues } from '#lib/server/forms.ts';
import { getProfile, updateProfile } from '#lib/server/profile.ts';
import type { Actions, PageServerLoad } from './$types';

// "Meus dados": the professional data printed on prescriptions. hooks.server.ts sends a doctor
// here, and only here, until it is filled in.
export const load: PageServerLoad = async ({ locals }) => {
	const profile = await getProfile(getDb(), locals.doctorId!);
	if (!profile) error(404, 'Não encontramos esta página.');
	return {
		profile: {
			crmNumber: profile.crmNumber ?? '',
			crmUf: profile.crmUf ?? '',
			officeAddress: profile.officeAddress ?? '',
			phone: profile.phone ? formatPhone(profile.phone) : ''
		},
		firstTime: !isProfileComplete(profile)
	};
};

export const actions: Actions = {
	default: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const values = profileFormValues(form);
		const parsed = parseProfileForm(form);
		if (!parsed.ok) return fail(400, { values, errors: parsed.errors });
		// In "Entrar como" the admin is who changed it; otherwise the doctor
		const result = await updateProfile(getDb(), locals.user!.id, locals.doctorId!, parsed.data);
		if (!result) error(404, 'Não encontramos esta página.');
		if (!result.wasComplete) {
			setFlash(cookies, 'Dados salvos. Agora é só começar.');
			redirect(303, '/pacientes');
		}
		setFlash(cookies, 'Dados salvos. As próximas receitas já saem com eles.');
		redirect(303, '/meus-dados');
	}
};
