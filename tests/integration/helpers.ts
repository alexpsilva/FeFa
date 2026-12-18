import { sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { connect } from '../../src/lib/server/db';
import { doctors } from '../../src/lib/server/db/schema';
import type { PatientInput } from '../../src/lib/server/records';

export function openTestDb() {
	return connect(inject('databaseUrl'), { max: 4 });
}

export type TestDb = ReturnType<typeof openTestDb>['db'];

/** Empties every table between tests. Fake data only, never real patients. */
export async function truncateAll(db: TestDb) {
	await db.execute(sql`truncate audit_events, encounters, patients, refresh_tokens, doctors restart identity cascade`);
}

let counter = 0;
export async function createDoctor(db: TestDb, overrides: Partial<{ name: string; email: string; active: boolean }> = {}) {
	counter += 1;
	const [doctor] = await db
		.insert(doctors)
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
