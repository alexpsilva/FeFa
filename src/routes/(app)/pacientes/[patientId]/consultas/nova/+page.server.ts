import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import { encounterFormValues, parseEncounterForm } from '#lib/server/forms.ts';
import { createEncounter, getPatient } from '#lib/server/records.ts';
import { todayInBrazil } from '#lib/format.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const patient = await getPatient(getDb(), locals.doctorId!, params.patientId);
	if (!patient) error(404, 'Paciente não encontrado.');
	return { patient: { id: patient.id, name: patient.name }, today: todayInBrazil() };
};

export const actions: Actions = {
	default: async ({ request, locals, params, cookies }) => {
		const form = await request.formData();
		const values = encounterFormValues(form);
		const parsed = parseEncounterForm(form);
		if (!parsed.ok) return fail(400, { values, errors: parsed.errors });

		const encounter = await createEncounter(getDb(), locals.doctorId!, params.patientId, parsed.data);
		if (!encounter) error(404, 'Paciente não encontrado.');
		setFlash(cookies, 'Consulta registrada.');
		redirect(303, `/pacientes/${params.patientId}`);
	}
};
