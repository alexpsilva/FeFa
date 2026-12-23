import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { loadTimeline } from '#lib/server/prescriptions.ts';
import { currentTemplate, exportPrescription, issuedForPatient } from '#lib/server/prescriptionExport.ts';
import { getPatient, listEncounters, sameCpfPatients } from '#lib/server/records.ts';
import { changesAt, currentPrescription, prescriptionAfter, type TimelineItem } from '#lib/prescription.ts';
import { todayInBrazil } from '#lib/format.ts';
import type { Actions, PageServerLoad } from './$types';

const show = (i: TimelineItem) => ({
	id: i.id,
	medicationName: i.medicationName,
	dosage: i.dosage,
	endsOn: i.endsOn,
	fromOtherDoctor: i.fromOtherDoctor,
	otherDoctorName: i.otherDoctorName
});

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const db = getDb();
	const doctorId = locals.doctorId!;
	const patient = await getPatient(db, doctorId, params.patientId);
	if (!patient) error(404, 'Paciente não encontrado.');
	const order = url.searchParams.get('ordem') === 'antigas' ? 'asc' : 'desc';
	const page = Math.max(1, Number(url.searchParams.get('pagina')) || 1);
	const [encounters, timeline, issued, template, sameCpf] = await Promise.all([
		listEncounters(db, doctorId, patient.id, { order, page }),
		loadTimeline(db, doctorId, patient.id),
		issuedForPatient(db, doctorId, patient.id),
		currentTemplate(db, doctorId),
		sameCpfPatients(db, doctorId, patient)
	]);
	const encounterById = new Map(timeline.encounters.map((e) => [e.id, e]));
	const today = todayInBrazil();
	const startedOn = new Map(timeline.encounters.map((e) => [e.id, e.occurredOn]));
	return {
		patient: {
			id: patient.id,
			name: patient.name,
			birthDate: patient.birthDate,
			cpf: patient.cpf,
			phones: patient.phones,
			address: patient.address,
			note: patient.note,
			imported: patient.importBatchId !== null
		},
		sameCpf,
		prescription: currentPrescription(timeline, today).map((i) => ({
			...show(i),
			since: startedOn.get(i.startedEncounterId) ?? null
		})),
		encounters: {
			...encounters!,
			items: encounters!.items.map((e) => {
				const changes = changesAt(timeline, e.id);
				return {
					...e,
					changes: {
						started: changes.started.map(show),
						changed: changes.changed.map((c) => ({ from: show(c.from), to: show(c.to) })),
						stopped: changes.stopped.map(show)
					},
					after: prescriptionAfter(timeline, e.id).map(show)
				};
			})
		},
		order,
		hasTemplate: template !== null,
		/** The law asks for the patient's address on the prescription: no export without it. */
		hasAddress: !!patient.address?.trim(),
		issued: issued.map((i) => {
			const encounter = i.encounterId ? encounterById.get(i.encounterId) : undefined;
			return {
				...i,
				encounterOn: encounter?.occurredOn ?? null,
				encounterIsChange: encounter?.kind === 'prescription_change'
			};
		})
	};
};

export const actions: Actions = {
	// "Baixar PDF" / "Imprimir": makes the PDF (or finds the identical one issued before) and
	// sends the browser to it
	exportar: async ({ request, locals, params }) => {
		const form = await request.formData();
		const rawEncounter = form.get('encounterId');
		const encounterId = typeof rawEncounter === 'string' && rawEncounter !== '' ? rawEncounter : null;
		const result = await exportPrescription(getDb(), locals.doctorId!, params.patientId, {
			encounterId,
			includeOtherDoctors: form.get('incluirOutros') === '1',
			today: todayInBrazil()
		});
		if (!result) error(404, 'Prescrição não encontrada.');
		if ('exportError' in result) {
			return fail(400, { exportError: result.exportError, needsAddress: result.needsAddress ?? false, exportFor: encounterId });
		}
		const download = form.get('modo') === 'baixar' ? '?baixar=1' : '';
		redirect(303, `/pacientes/${params.patientId}/receitas/${result.id}${download}`);
	}
};
