import { error } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { getPatient, listEncounters } from '#lib/server/records.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const db = getDb();
	const patient = await getPatient(db, locals.doctorId!, params.patientId);
	if (!patient) error(404, 'Paciente não encontrado.');
	const order = url.searchParams.get('ordem') === 'antigas' ? 'asc' : 'desc';
	const page = Math.max(1, Number(url.searchParams.get('pagina')) || 1);
	const encounters = await listEncounters(db, locals.doctorId!, patient.id, { order, page });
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
		encounters: encounters!,
		order
	};
};
