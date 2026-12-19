import { fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import { parseUserForm, userFormValues } from '#lib/server/forms.ts';
import { createDoctor } from '#lib/server/users.ts';
import type { Actions } from './$types';

const EMAIL_TAKEN = 'Já existe um usuário com este e-mail.';

export const actions: Actions = {
	default: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const values = userFormValues(form);
		const parsed = parseUserForm(form);
		if (!parsed.ok) return fail(400, { values, errors: parsed.errors });
		const result = await createDoctor(getDb(), locals.user!.id, parsed.data);
		if ('emailTaken' in result) return fail(409, { values, errors: { email: EMAIL_TAKEN } });
		setFlash(cookies, 'Usuário cadastrado.');
		redirect(303, `/usuarios/${result.id}`);
	}
};
