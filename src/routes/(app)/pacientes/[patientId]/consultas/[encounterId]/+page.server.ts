import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { setFlash } from '#lib/server/flash.ts';
import {
	encounterFormValues,
	parseEncounterWithPrescription,
	parsePrescriptionChangeForm,
	prescriptionFormValues
} from '#lib/server/forms.ts';
import { loadTimeline, prescriptionDeletionImpact, prescriptionFormData } from '#lib/server/prescriptions.ts';
import {
	getEncounter,
	getPatient,
	isConflict,
	isDeletionBlocked,
	isPrescriptionRefusal,
	listEncounterChanges,
	softDeleteEncounter,
	updateEncounter
} from '#lib/server/records.ts';
import { todayInBrazil } from '#lib/format.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const db = getDb();
	const doctorId = locals.doctorId!;
	const patient = await getPatient(db, doctorId, params.patientId);
	const encounter = patient && (await getEncounter(db, doctorId, patient.id, params.encounterId));
	if (!patient || !encounter) error(404, 'Consulta não encontrada.');
	const [changes, timeline, impact] = await Promise.all([
		listEncounterChanges(db, doctorId, patient.id, encounter.id),
		loadTimeline(db, doctorId, patient.id),
		prescriptionDeletionImpact(db, doctorId, patient.id, encounter.id)
	]);
	return {
		patient: { id: patient.id, name: patient.name },
		encounter: {
			id: encounter.id,
			occurredOn: encounter.occurredOn,
			note: encounter.note,
			kind: encounter.kind as 'consultation' | 'prescription_change',
			updatedAt: encounter.updatedAt.toISOString()
		},
		prescription: prescriptionFormData(timeline, encounter.id, todayInBrazil()),
		deletion: {
			started: impact.changes.started.map((i) => i.medicationName),
			changed: impact.changes.changed.map((c) => ({ from: c.from.medicationName, to: c.to.medicationName })),
			stopped: impact.changes.stopped.map((i) => i.medicationName),
			blockedBy: impact.blockers
		},
		changes: (changes ?? []).map((c) => ({
			at: c.at,
			action: c.action,
			actorName: c.actorName,
			before: c.before as { occurredOn?: string; note?: string } | null
		}))
	};
};

export const actions: Actions = {
	save: async ({ request, locals, params, cookies }) => {
		const db = getDb();
		const encounter = await getEncounter(db, locals.doctorId!, params.patientId, params.encounterId);
		if (!encounter) error(404, 'Consulta não encontrada.');
		const isChange = encounter.kind === 'prescription_change';
		const form = await request.formData();
		const values = isChange ? { ...encounterFormValues(form), note: '' } : encounterFormValues(form);
		const prescription = prescriptionFormValues(form);
		const parsed = isChange ? parsePrescriptionChangeForm(form) : parseEncounterWithPrescription(form);
		if (!parsed.ok) {
			return fail(400, {
				values,
				prescription,
				errors: parsed.errors,
				prescriptionError: parsed.prescriptionError
			});
		}

		const expected = form.get('updatedAt');
		const result = await updateEncounter(
			db,
			locals.doctorId!,
			params.patientId,
			params.encounterId,
			parsed.encounter,
			typeof expected === 'string' ? expected : undefined,
			parsed.prescription
		);
		if (!result) error(404, 'Consulta não encontrada.');
		if (isConflict(result)) {
			return fail(409, { values, prescription, conflict: true, updatedAt: result.current.toISOString() });
		}
		if (isPrescriptionRefusal(result)) {
			return fail(409, { values, prescription, errors: {}, prescriptionError: result.prescriptionError });
		}
		setFlash(cookies, isChange ? 'Prescrição alterada.' : 'Consulta salva.');
		redirect(303, `/pacientes/${params.patientId}`);
	},

	delete: async ({ locals, params, cookies }) => {
		const db = getDb();
		const encounter = await getEncounter(db, locals.doctorId!, params.patientId, params.encounterId);
		if (!encounter) error(404, 'Consulta não encontrada.');
		const result = await softDeleteEncounter(db, locals.doctorId!, params.patientId, params.encounterId);
		if (!result) error(404, 'Consulta não encontrada.');
		if (isDeletionBlocked(result)) return fail(409, { deleteBlocked: true });
		setFlash(cookies, encounter.kind === 'prescription_change' ? 'Alteração de prescrição excluída.' : 'Consulta excluída.');
		redirect(303, `/pacientes/${params.patientId}`);
	}
};
