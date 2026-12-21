import { fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import { parseTestDoctorForm } from '#lib/server/forms.ts';
import { createTestDoctor, listUsers } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const all = await listUsers(getDb());
	return {
		users: all.filter((u) => u.testExpiresAt === null),
		testDoctors: all.filter((u) => u.testExpiresAt !== null)
	};
};

export const actions: Actions = {
	createTest: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const parsed = parseTestDoctorForm(form);
		if (!parsed.ok) return fail(400, { testName: String(form.get('name') ?? ''), testErrors: parsed.errors });
		const doctor = await createTestDoctor(getDb(), locals.user!.id, parsed.name);
		setFlash(cookies, 'Médico de teste criado.');
		redirect(303, `/usuarios/${doctor.id}`);
	}
};
