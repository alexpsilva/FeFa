// Wipes the test database, applies the migrations and adds fictional accounts. The admin is added
// directly in the database, as in production.
import postgres from 'postgres';
import { resetDatabase, testDatabaseUrl } from '../integration/global-setup';
import { ADMIN, DOCTOR_A, DOCTOR_B, PROFILE } from './fixtures';

export default async function setup() {
	const url = testDatabaseUrl();
	await resetDatabase(url);
	const sql = postgres(url, { max: 1, onnotice: () => {} });
	try {
		for (const d of [DOCTOR_A, DOCTOR_B]) {
			await sql`
				insert into users (name, email, crm_number, crm_uf, office_address)
				values (${d.name}, ${d.email}, ${PROFILE.crmNumber}, ${PROFILE.crmUf}, ${PROFILE.officeAddress})`;
		}
		await sql`insert into users (name, email, role) values (${ADMIN.name}, ${ADMIN.email}, 'admin')`;
	} finally {
		await sql.end();
	}
}
