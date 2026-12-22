import { fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import { currentTemplate, DEFAULT_FONT_SIZE, saveTemplate, TemplateError } from '#lib/server/prescriptionExport.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const template = await currentTemplate(getDb(), locals.doctorId!);
	return { template, defaultFontSize: DEFAULT_FONT_SIZE };
};

function parseAreas(raw: FormDataEntryValue | null): unknown {
	if (typeof raw !== 'string' || raw === '') return null;
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

export const actions: Actions = {
	default: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const file = form.get('image');
		const image = file instanceof File && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : null;
		const values = {
			paper: String(form.get('paper') ?? ''),
			fontSize: Number(form.get('fontSize')),
			areas: parseAreas(form.get('areas'))
		};
		try {
			await saveTemplate(getDb(), locals.doctorId!, { image, ...values });
		} catch (e) {
			if (e instanceof TemplateError) return fail(400, { error: e.message, values });
			throw e;
		}
		setFlash(cookies, 'Modelo de receita salvo.');
		redirect(303, '/modelo-receita');
	}
};
