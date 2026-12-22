#!/usr/bin/env node
// Writes a new SQL migration that adds every name in data/catalogo-inicial.txt to the shared,
// read-only medication catalog, with the brand names listed after "|" on its line. Names and brand
// names already in the catalog are left as they are, so running it after editing the file only
// adds the new ones. Removing a line or a brand does not remove it: prescriptions may point to it.
//
//   npm run catalog:migration
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

/** Same rule as normalizeName in src/lib/format.ts. @param {string} name */
const normalize = (name) =>
	name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The catalog file's entries: one medication per line, optionally followed by "|" and its brand
 * names separated by commas, e.g. "Clonazepam 2 mg, comprimido | Rivotril".
 * @typedef {{ name: string; brands: string[] }} CatalogEntry
 * @param {string} text
 * @returns {CatalogEntry[]}
 */
export function catalogEntries(text) {
	const seen = new Set();
	const entries = [];
	for (const raw of text.split('\n')) {
		const line = raw.replace(/\s+/g, ' ').trim();
		if (!line || line.startsWith('#')) continue;
		const [namePart, brandPart, extra] = line.split('|');
		if (extra !== undefined) throw new Error(`More than one "|" on a catalog line: ${line}`);
		const name = namePart.trim();
		if (!name) throw new Error(`Catalog line without a medication name: ${line}`);
		const key = normalize(name);
		if (seen.has(key)) throw new Error(`Repeated medication in the catalog: ${name}`);
		seen.add(key);
		const brands = [];
		const brandKeys = new Set();
		for (const b of (brandPart ?? '').split(',')) {
			const brand = b.trim();
			if (!brand) continue;
			const brandKey = normalize(brand);
			if (brandKeys.has(brandKey)) throw new Error(`Repeated brand "${brand}" for ${name}`);
			brandKeys.add(brandKey);
			brands.push(brand);
		}
		entries.push({ name, brands });
	}
	return entries;
}

/** @param {CatalogEntry[]} entries */
export function catalogSql(entries) {
	const quote = (/** @type {string} */ v) => `'${v.replaceAll("'", "''")}'`;
	const rows = entries.map(({ name }) => `\t(${quote(name)}, ${quote(normalize(name))})`).join(',\n');
	let sqlText =
		'-- Shared medication catalog, generated from data/catalogo-inicial.txt by scripts/catalog-migration.js.\n' +
		`INSERT INTO "medications" ("name", "name_search") VALUES\n${rows}\n` +
		'ON CONFLICT ("name_search") WHERE "doctor_id" IS NULL DO NOTHING;\n';
	const brandRows = entries.flatMap(({ name, brands }) =>
		brands.map((b) => `\t(${quote(normalize(name))}, ${quote(b)}, ${quote(normalize(b))})`)
	);
	if (brandRows.length) {
		sqlText +=
			'--> statement-breakpoint\n' +
			'INSERT INTO "medication_brands" ("medication_id", "brand", "brand_search")\n' +
			'SELECT m."id", v.brand, v.brand_search FROM (VALUES\n' +
			`${brandRows.join(',\n')}\n` +
			') AS v(name_search, brand, brand_search)\n' +
			'JOIN "medications" m ON m."name_search" = v.name_search AND m."doctor_id" IS NULL\n' +
			'ON CONFLICT ("medication_id", "brand_search") DO NOTHING;\n';
	}
	return sqlText;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const entries = catalogEntries(fs.readFileSync(path.join(root, 'data/catalogo-inicial.txt'), 'utf8'));
	const out = execFileSync('npx', ['drizzle-kit', 'generate', '--custom', '--name', 'medication_catalog'], {
		cwd: root,
		encoding: 'utf8'
	});
	const file = out.match(/drizzle[\\/][\w-]+\.sql/)?.[0];
	if (!file) throw new Error(`Could not find the new migration file in:\n${out}`);
	fs.writeFileSync(path.join(root, file), catalogSql(entries));
	const brands = entries.reduce((n, e) => n + e.brands.length, 0);
	console.log(`${file}: ${entries.length} medications, ${brands} brand names.`);
}
