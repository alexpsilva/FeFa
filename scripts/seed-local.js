#!/usr/bin/env node
// Fills a LOCAL database with fictional accounts and patients, so FeFa can be used and tested on
// this computer with real sign-ins (email and password; Google does not work on localhost without
// its own OAuth client). Run the migrations first:
//
//   npm run db:migrate && npm run db:seed
//
// Accounts (all with the same password, FEFA_SEED_PASSWORD or the default printed at the end):
//   admin.local@fefa.test   admin
//   medica.local@fefa.test  doctor, with fictional patients and consultations
//   medico.local@fefa.test  second doctor, empty: for checking that doctors never see each other
//
// It refuses to run against anything but a database on this computer, and when Vercel variables
// are set, so these accounts can never reach production or a preview. Running it again resets the
// passwords and adds nothing twice. Fictional data only.
import { hash } from '@node-rs/argon2';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
	console.error('DATABASE_URL is not set.');
	process.exit(1);
}
const host = new URL(url).hostname;
if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host) || process.env.VERCEL || process.env.VERCEL_ENV) {
	console.error(`Refusing to seed ${host}: this script only fills a database on this computer.`);
	process.exit(1);
}

const password = process.env.FEFA_SEED_PASSWORD || 'fefa-local-somente-teste';
if ([...password].length < 12) {
	console.error('FEFA_SEED_PASSWORD needs at least 12 characters, like any FeFa password.');
	process.exit(1);
}

const normalizeName = (name) =>
	name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

const sql = postgres(url, { max: 1, onnotice: () => {} });
// 2 = argon2id, with the same settings as src/lib/server/auth/password.ts
const passwordHash = await hash(password, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });

async function account(tx, name, email, role) {
	const [row] = await tx`
		insert into users (name, email, role, password_hash, password_set_at)
		values (${name}, ${email}, ${role}, ${passwordHash}, now())
		on conflict (email) do update
			set password_hash = excluded.password_hash, password_set_at = now(), active = true, updated_at = now()
		returning id`;
	return row.id;
}

const PATIENTS = [
	{ name: 'Ana Beatriz Fictícia', birth: '1985-03-12', phone: '(21) 99999-0001', address: 'Rua Fictícia, 100, Centro, Rio de Janeiro - RJ', notes: ['Consulta de rotina. Pressão 12x8.', 'Retorno com exames normais.'] },
	{ name: 'Carlos Eduardo Exemplo', birth: '1962-11-30', phone: '(21) 99999-0002', address: 'Avenida Exemplo, 2000, apto 301, Tijuca, Rio de Janeiro - RJ', notes: ['Queixa de dor lombar há duas semanas.'] },
	{ name: 'Joana de Teste', birth: '2001-07-04', phone: '(21) 99999-0003', notes: [] }
];

try {
	await sql.begin(async (tx) => {
		await account(tx, 'Admin Local', 'admin.local@fefa.test', 'admin');
		const doctor = await account(tx, 'Dra. Local', 'medica.local@fefa.test', 'doctor');
		// Dra. Local has her professional data; Dr. Isolamento gets "Meus dados" on first access
		await tx`
			update users set crm_number = '123456', crm_uf = 'RJ', office_address = 'Rua do Consultório Fictício, 10, sala 201, Botafogo, Rio de Janeiro - RJ'
			where id = ${doctor} and crm_number is null`;
		await account(tx, 'Dr. Isolamento', 'medico.local@fefa.test', 'doctor');

		const [{ count }] = await tx`select count(*)::int as count from patients where doctor_id = ${doctor}`;
		if (count > 0) return;
		for (const [i, p] of PATIENTS.entries()) {
			const [patient] = await tx`
				insert into patients (doctor_id, name, name_search, birth_date, phones, address, created_by, updated_by)
				values (${doctor}, ${p.name}, ${normalizeName(p.name)}, ${p.birth}, ${[p.phone]}, ${p.address ?? null}, ${doctor}, ${doctor})
				returning id`;
			for (const [j, note] of p.notes.entries()) {
				await tx`
					insert into encounters (doctor_id, patient_id, occurred_on, note, created_by, updated_by)
					values (${doctor}, ${patient.id}, current_date - ${(i + 1) * 30 - j * 7}::int, ${note}, ${doctor}, ${doctor})`;
			}
		}
	});
	console.log('Local accounts ready (password: the value of FEFA_SEED_PASSWORD, or "fefa-local-somente-teste"):');
	console.log('  admin.local@fefa.test   admin');
	console.log('  medica.local@fefa.test  doctor, with professional data and fictional patients (one without address)');
	console.log('  medico.local@fefa.test  doctor, empty: fills in "Meus dados" on first access');
} finally {
	await sql.end();
}
