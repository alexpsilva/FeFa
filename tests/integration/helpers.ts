import { sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { connect } from '../../src/lib/server/db';
import { users } from '../../src/lib/server/db/schema';
import { createEncounter as createEncounterOrRefusal, type PatientInput } from '../../src/lib/server/records';

/** createEncounter for tests that do not expect a prescription refusal. */
export async function createEncounter(...args: Parameters<typeof createEncounterOrRefusal>) {
	const result = await createEncounterOrRefusal(...args);
	if (result && 'prescriptionError' in result) throw new Error(result.prescriptionError);
	return result;
}

export function openTestDb() {
	return connect(inject('databaseUrl'), { max: 4 });
}

export type TestDb = ReturnType<typeof openTestDb>['db'];

/** Empties every table between tests. Fake data only, never real patients. */
export async function truncateAll(db: TestDb) {
	await db.execute(sql`truncate admin_access_events, audit_events, prescription_items, encounters, patients, refresh_tokens restart identity cascade`);
	await db.execute(sql`delete from medications where doctor_id is not null`);
	await db.execute(sql`delete from users`);
}

let counter = 0;
export async function createDoctor(
	db: TestDb,
	overrides: Partial<{ name: string; email: string; active: boolean; role: 'admin' | 'doctor' }> = {}
) {
	counter += 1;
	const [doctor] = await db
		.insert(users)
		.values({ name: `Dra. Teste ${counter}`, email: `medica${counter}@exemplo.com`, ...overrides })
		.returning();
	return doctor;
}

export function patientInput(overrides: Partial<PatientInput> = {}): PatientInput {
	return {
		name: 'Paciente Fictício',
		birthDate: '1980-05-17',
		cpf: null,
		phones: ['(21) 99999-0000'],
		address: null,
		note: null,
		...overrides
	};
}

export async function createAdmin(db: TestDb, overrides: Partial<{ name: string; email: string; active: boolean }> = {}) {
	counter += 1;
	return createDoctor(db, { name: `Admin Teste ${counter}`, email: `admin${counter}@exemplo.com`, role: 'admin', ...overrides });
}
