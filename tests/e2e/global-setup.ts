// Wipes the test database, applies the migrations and adds two fictional doctors.
import postgres from 'postgres';
import { resetDatabase, testDatabaseUrl } from '../integration/global-setup';
import { DOCTOR_A, DOCTOR_B } from './fixtures';

export default async function setup() {
	const url = testDatabaseUrl();
	await resetDatabase(url);
	const sql = postgres(url, { max: 1, onnotice: () => {} });
	try {
		for (const d of [DOCTOR_A, DOCTOR_B]) {
			await sql`insert into doctors (name, email) values (${d.name}, ${d.email})`;
		}
	} finally {
		await sql.end();
	}
}
