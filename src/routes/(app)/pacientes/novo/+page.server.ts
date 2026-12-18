import { fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import { parsePatientForm, patientFormValues } from '#lib/server/forms.ts';
import { createPatient, findPossibleDuplicates } from '#lib/server/records.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const values = patientFormValues(form);
		const parsed = parsePatientForm(form);
		if (!parsed.ok) return fail(400, { values, errors: parsed.errors });

		const db = getDb();
		if (form.get('confirmDuplicate') !== 'yes') {
			const duplicates = await findPossibleDuplicates(db, locals.doctorId!, parsed.data);
			if (duplicates.length) return fail(409, { values, duplicates });
		}

		const patient = await createPatient(db, locals.doctorId!, parsed.data);
		setFlash(cookies, 'Paciente cadastrado.');
		redirect(303, `/pacientes/${patient.id}`);
	}
};
