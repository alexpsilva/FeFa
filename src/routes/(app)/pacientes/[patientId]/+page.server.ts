import { error } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { loadTimeline } from '#lib/server/prescriptions.ts';
import { getPatient, listEncounters } from '#lib/server/records.ts';
import { changesAt, currentPrescription, prescriptionAfter, type TimelineItem } from '#lib/prescription.ts';
import { todayInBrazil } from '#lib/format.ts';
import type { PageServerLoad } from './$types';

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
	const [encounters, timeline] = await Promise.all([
		listEncounters(db, doctorId, patient.id, { order, page }),
		loadTimeline(db, doctorId, patient.id)
	]);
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
			note: patient.note
		},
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
		order
	};
};
