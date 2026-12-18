#!/usr/bin/env node
// Operator tasks for doctor accounts (invitations are manual in the first release).
//
//   npm run doctor:add -- medica@exemplo.com "Dra. Nome"
//   npm run doctor:deactivate -- medica@exemplo.com   # also revokes refresh tokens
//   npm run doctor:activate -- medica@exemplo.com
//
// Deactivation keeps the account and all of its patient and encounter records.
import postgres from 'postgres';

const [command, rawEmail, ...nameParts] = process.argv.slice(2);
const email = rawEmail?.trim().toLowerCase();
const url = process.env.DATABASE_URL;

if (!url) {
	console.error('DATABASE_URL is not set.');
	process.exit(1);
}
if (!email || !email.includes('@')) {
	console.error('Usage: doctor.js <add|deactivate|activate> <email> [name]');
	process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
	if (command === 'add') {
		const name = nameParts.join(' ').trim() || email;
		const [doctor] = await sql`
			insert into doctors (name, email) values (${name}, ${email})
			on conflict (email) do update set name = excluded.name, active = true, updated_at = now()
			returning id, name, email, active`;
		console.log('Doctor ready:', doctor);
	} else if (command === 'deactivate') {
		await sql.begin(async (tx) => {
			const rows = await tx`update doctors set active = false, updated_at = now() where email = ${email} returning id`;
			if (rows.length === 0) throw new Error(`No doctor with email ${email}`);
			await tx`update refresh_tokens set revoked_at = now() where doctor_id = ${rows[0].id} and revoked_at is null`;
		});
		console.log(`Deactivated ${email}. Open sessions end when their access token expires.`);
	} else if (command === 'activate') {
		const rows = await sql`update doctors set active = true, updated_at = now() where email = ${email} returning id`;
		if (rows.length === 0) throw new Error(`No doctor with email ${email}`);
		console.log(`Activated ${email}.`);
	} else {
		throw new Error(`Unknown command: ${command}`);
	}
} catch (e) {
	console.error(e instanceof Error ? e.message : e);
	process.exitCode = 1;
} finally {
	await sql.end();
}
