#!/usr/bin/env node
// Writes a new SQL migration that adds every name in data/catalogo-inicial.txt to the shared,
// read-only medication catalog. Names already in the catalog are left as they are, so running it
// after editing the file only adds the new lines. Removing a line does not remove the medication:
// prescriptions may point to it.
//
//   npm run catalog:migration
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

/** Same rule as normalizeName in src/lib/format.ts. */
const normalize = (name) =>
	name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function catalogNames(text) {
	const seen = new Set();
	const names = [];
	for (const raw of text.split('\n')) {
		const name = raw.replace(/\s+/g, ' ').trim();
		if (!name || name.startsWith('#')) continue;
		const key = normalize(name);
		if (seen.has(key)) throw new Error(`Repeated medication in the catalog: ${name}`);
		seen.add(key);
		names.push(name);
	}
	return names;
}

export function catalogSql(names) {
	const quote = (v) => `'${v.replaceAll("'", "''")}'`;
	const rows = names.map((n) => `\t(${quote(n)}, ${quote(normalize(n))})`).join(',\n');
	return (
		'-- Shared medication catalog, generated from data/catalogo-inicial.txt by scripts/catalog-migration.js.\n' +
		`INSERT INTO "medications" ("name", "name_search") VALUES\n${rows}\n` +
		'ON CONFLICT ("name_search") WHERE "doctor_id" IS NULL DO NOTHING;\n'
	);
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const names = catalogNames(fs.readFileSync(path.join(root, 'data/catalogo-inicial.txt'), 'utf8'));
	const out = execFileSync('npx', ['drizzle-kit', 'generate', '--custom', '--name', 'medication_catalog'], {
		cwd: root,
		encoding: 'utf8'
	});
	const file = out.match(/drizzle[\\/][\w-]+\.sql/)?.[0];
	if (!file) throw new Error(`Could not find the new migration file in:\n${out}`);
	fs.writeFileSync(path.join(root, file), catalogSql(names));
	console.log(`${file}: ${names.length} medications.`);
}
