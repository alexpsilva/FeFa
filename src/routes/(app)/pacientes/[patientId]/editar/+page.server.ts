import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import { parsePatientForm, patientFormValues } from '#lib/server/forms.ts';
import { getPatient, isConflict, softDeletePatient, updatePatient } from '#lib/server/records.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const patient = await getPatient(getDb(), locals.doctorId!, params.patientId);
	if (!patient) error(404, 'Paciente não encontrado.');
	return {
		patient: {
			id: patient.id,
			name: patient.name,
			birthDate: patient.birthDate ?? '',
			cpf: patient.cpf ?? '',
			phones: patient.phones,
			address: patient.address ?? '',
			note: patient.note ?? '',
			updatedAt: patient.updatedAt.toISOString()
		}
	};
};

export const actions: Actions = {
	save: async ({ request, locals, params, cookies }) => {
		const form = await request.formData();
		const values = patientFormValues(form);
		const parsed = parsePatientForm(form);
		if (!parsed.ok) return fail(400, { values, errors: parsed.errors });

		const expected = form.get('updatedAt');
		const result = await updatePatient(
			getDb(),
			locals.doctorId!,
			params.patientId,
			parsed.data,
			typeof expected === 'string' ? expected : undefined
		);
		if (!result) error(404, 'Paciente não encontrado.');
		if (isConflict(result)) return fail(409, { values, conflict: true, updatedAt: result.current.toISOString() });

		setFlash(cookies, 'Dados do paciente salvos.');
		redirect(303, `/pacientes/${params.patientId}`);
	},

	delete: async ({ locals, params, cookies }) => {
		const deleted = await softDeletePatient(getDb(), locals.doctorId!, params.patientId);
		if (!deleted) error(404, 'Paciente não encontrado.');
		setFlash(cookies, 'Paciente excluído. Para recuperar, fale com o suporte.');
		redirect(303, '/pacientes');
	}
};
