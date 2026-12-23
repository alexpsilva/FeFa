import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import { parsePrescriptionChangeForm, prescriptionFormValues } from '#lib/server/forms.ts';
import { loadTimeline, prescriptionFormData } from '#lib/server/prescriptions.ts';
import { createEncounter, getPatient, isPrescriptionRefusal } from '#lib/server/records.ts';
import { todayInBrazil } from '#lib/format.ts';
import type { Actions, PageServerLoad } from './$types';

/** "Alterar prescrição": an entry with only a date and medication changes, no consultation text. */
export const load: PageServerLoad = async ({ locals, params }) => {
	const db = getDb();
	const patient = await getPatient(db, locals.doctorId!, params.patientId);
	if (!patient) error(404, 'Paciente não encontrado.');
	const today = todayInBrazil();
	const timeline = await loadTimeline(db, locals.doctorId!, patient.id);
	return {
		patient: { id: patient.id, name: patient.name },
		today,
		prescription: prescriptionFormData(timeline, null, today)
	};
};

export const actions: Actions = {
	default: async ({ request, locals, params, cookies }) => {
		const form = await request.formData();
		const values = { occurredOn: String(form.get('occurredOn') ?? ''), note: '' };
		const prescription = prescriptionFormValues(form);
		const parsed = parsePrescriptionChangeForm(form);
		if (!parsed.ok) {
			return fail(400, { values, prescription, errors: parsed.errors, prescriptionError: parsed.prescriptionError });
		}

		const result = await createEncounter(getDb(), locals.doctorId!, params.patientId, parsed.encounter, parsed.prescription);
		if (!result) error(404, 'Paciente não encontrado.');
		if (isPrescriptionRefusal(result)) {
			return fail(409, { values, prescription, errors: {}, prescriptionError: result.prescriptionError });
		}
		setFlash(cookies, 'Prescrição alterada.');
		redirect(303, `/pacientes/${params.patientId}`);
	}
};
