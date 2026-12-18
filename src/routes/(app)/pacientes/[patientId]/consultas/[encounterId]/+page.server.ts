import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import { encounterFormValues, parseEncounterForm } from '#lib/server/forms.ts';
import {
	getEncounter,
	getPatient,
	isConflict,
	listEncounterChanges,
	softDeleteEncounter,
	updateEncounter
} from '#lib/server/records.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const db = getDb();
	const doctorId = locals.doctorId!;
	const patient = await getPatient(db, doctorId, params.patientId);
	const encounter = patient && (await getEncounter(db, doctorId, patient.id, params.encounterId));
	if (!patient || !encounter) error(404, 'Consulta não encontrada.');
	const changes = (await listEncounterChanges(db, doctorId, patient.id, encounter.id)) ?? [];
	return {
		patient: { id: patient.id, name: patient.name },
		encounter: {
			id: encounter.id,
			occurredOn: encounter.occurredOn,
			note: encounter.note,
			updatedAt: encounter.updatedAt.toISOString()
		},
		changes: changes.map((c) => ({
			at: c.at,
			action: c.action,
			actorName: c.actorName,
			before: c.before as { occurredOn?: string; note?: string } | null
		}))
	};
};

export const actions: Actions = {
	save: async ({ request, locals, params, cookies }) => {
		const form = await request.formData();
		const values = encounterFormValues(form);
		const parsed = parseEncounterForm(form);
		if (!parsed.ok) return fail(400, { values, errors: parsed.errors });

		const expected = form.get('updatedAt');
		const result = await updateEncounter(
			getDb(),
			locals.doctorId!,
			params.patientId,
			params.encounterId,
			parsed.data,
			typeof expected === 'string' ? expected : undefined
		);
		if (!result) error(404, 'Consulta não encontrada.');
		if (isConflict(result)) {
			return fail(409, { values, conflict: true, updatedAt: result.current.toISOString() });
		}
		setFlash(cookies, 'Consulta salva.');
		redirect(303, `/pacientes/${params.patientId}`);
	},

	delete: async ({ locals, params, cookies }) => {
		const deleted = await softDeleteEncounter(getDb(), locals.doctorId!, params.patientId, params.encounterId);
		if (!deleted) error(404, 'Consulta não encontrada.');
		setFlash(cookies, 'Consulta excluída. Para recuperar, fale com o suporte.');
		redirect(303, `/pacientes/${params.patientId}`);
	}
};
