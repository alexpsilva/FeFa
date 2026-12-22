import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { medicationBrands, medications, prescriptionItems } from '../../src/lib/server/db/schema';
import { normalizeName } from '../../src/lib/format';
import { searchMedications, type ItemFields } from '../../src/lib/server/prescriptions';
import { createPatient } from '../../src/lib/server/records';
import { catalogEntries, catalogSql } from '../../scripts/catalog-migration.js';
import { createDoctor, createEncounter, openTestDb, patientInput, truncateAll } from './helpers';

// Fictional brand names only: real ones come from data/catalogo-inicial.txt through migrations.
const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

const CLONAZEPAM = 'Clonazepam 2 mg, comprimido';

async function loadBrands(text: string) {
	await db.execute(sql.raw(catalogSql(catalogEntries(text)).replaceAll('--> statement-breakpoint\n', '')));
}

async function catalogRow(name: string) {
	const [row] = await db
		.select()
		.from(medications)
		.where(and(isNull(medications.doctorId), eq(medications.nameSearch, normalizeName(name))));
	return row;
}

const fields = (medicationName: string, extra: Partial<ItemFields> = {}): ItemFields => ({
	medicationName,
	medicationId: null,
	dosage: '1 comprimido à noite',
	endsOn: null,
	fromOtherDoctor: false,
	otherDoctorName: null,
	...extra
});

describe('catalog file', () => {
	it('reads medication names with optional brand names after "|"', () => {
		expect(
			catalogEntries(
				['# comentário', 'Clonazepam 2 mg, comprimido | Calmafictício, Sonofictício', 'Dipirona 500 mg, comprimido', ''].join('\n')
			)
		).toEqual([
			{ name: 'Clonazepam 2 mg, comprimido', brands: ['Calmafictício', 'Sonofictício'] },
			{ name: 'Dipirona 500 mg, comprimido', brands: [] }
		]);
	});

	it('refuses repeated medications or brands and extra "|"', () => {
		expect(() => catalogEntries('Dipirona 500 mg, comprimido\nDIPIRONA 500 mg, comprimido')).toThrow(/Repeated medication/);
		expect(() => catalogEntries('Dipirona 500 mg, comprimido | Marca A, marca a')).toThrow(/Repeated brand/);
		expect(() => catalogEntries('Dipirona 500 mg, comprimido | A | B')).toThrow(/More than one/);
	});

	it('adds brand names to catalog medications already loaded, once', async () => {
		await loadBrands(`${CLONAZEPAM} | Calmafictício`);
		await loadBrands(`${CLONAZEPAM} | Calmafictício`);
		const clonazepam = await catalogRow(CLONAZEPAM);
		const brands = await db.select().from(medicationBrands).where(eq(medicationBrands.medicationId, clonazepam.id));
		expect(brands.filter((b) => b.brand === 'Calmafictício')).toHaveLength(1);
		// The real catalog file also gives clonazepam its brand names
		expect(brands.map((b) => b.brand)).toContain('Rivotril');
	});
});

describe('medication search by brand', () => {
	it('finds Rivotril and Lexapro through the real catalog file', async () => {
		const doctor = await createDoctor(db);
		const rivotril = await searchMedications(db, doctor.id, 'rivotril');
		expect(rivotril.map((m) => m.name)).toContain(CLONAZEPAM);
		expect(rivotril.every((m) => m.brand === 'Rivotril' && m.name.startsWith('Clonazepam'))).toBe(true);
		expect((await searchMedications(db, doctor.id, 'lexapro')).map((m) => m.name)).toContain('Escitalopram 10 mg, comprimido revestido');
	});

	it('lists strengths in numeric order', async () => {
		const doctor = await createDoctor(db);
		const names = (await searchMedications(db, doctor.id, 'losartana')).map((m) => m.name);
		expect(names.indexOf('Losartana potássica 50 mg, comprimido')).toBeLessThan(
			names.indexOf('Losartana potássica 100 mg, comprimido revestido')
		);
	});

	it('finds the catalog medication by its brand and shows the brand', async () => {
		await loadBrands(`${CLONAZEPAM} | Calmafictício`);
		const doctor = await createDoctor(db);
		expect(await searchMedications(db, doctor.id, 'calmafic')).toEqual([
			{ id: (await catalogRow(CLONAZEPAM)).id, name: CLONAZEPAM, brand: 'Calmafictício' }
		]);
		// Accents and case do not matter
		expect((await searchMedications(db, doctor.id, 'CALMAFICTICIO')).map((m) => m.name)).toEqual([CLONAZEPAM]);
		// Searching by the generic name shows no brand
		const byName = await searchMedications(db, doctor.id, 'clonazepam 2 mg');
		expect(byName).toEqual([{ id: (await catalogRow(CLONAZEPAM)).id, name: CLONAZEPAM, brand: null }]);
	});

	it('records the generic name when the doctor picks a suggestion found by brand', async () => {
		await loadBrands(`${CLONAZEPAM} | Calmafictício`);
		const doctor = await createDoctor(db);
		const patient = await createPatient(db, doctor.id, patientInput());
		const [picked] = await searchMedications(db, doctor.id, 'calmafic');
		await createEncounter(db, doctor.id, patient!.id, { occurredOn: '2026-01-10', note: 'x' }, {
			current: [],
			added: [{ itemId: null, remove: false, fields: fields(picked.name, { medicationId: picked.id }) }]
		});
		const [item] = await db.select().from(prescriptionItems);
		expect(item.medicationName).toBe(CLONAZEPAM);
		expect(item.medicationId).toBe(picked.id);
		expect(await db.select().from(medications).where(eq(medications.doctorId, doctor.id))).toHaveLength(0);
	});

	it('shows a name once when a doctor has their own medication with a catalog name', async () => {
		const doctor = await createDoctor(db);
		const catalog = await catalogRow('Dipirona 500 mg, comprimido');
		await db
			.insert(medications)
			.values({ doctorId: doctor.id, name: 'Dipirona 500 mg, comprimido', nameSearch: catalog.nameSearch });
		expect(await searchMedications(db, doctor.id, 'dipirona 500 mg, comp')).toEqual([
			{ id: catalog.id, name: 'Dipirona 500 mg, comprimido', brand: null }
		]);
	});

	it("never shows another doctor's medications, by name or brand", async () => {
		await loadBrands(`${CLONAZEPAM} | Calmafictício`);
		const owner = await createDoctor(db);
		const other = await createDoctor(db);
		await db.insert(medications).values({ doctorId: owner.id, name: 'Calmafictício Secreto 1 mg', nameSearch: 'calmaficticio secreto 1 mg' });
		expect((await searchMedications(db, owner.id, 'calmafic')).map((m) => m.name).sort()).toEqual(
			['Calmafictício Secreto 1 mg', CLONAZEPAM].sort()
		);
		expect((await searchMedications(db, other.id, 'calmafic')).map((m) => m.name)).toEqual([CLONAZEPAM]);
	});
});

describe('brand names in the database', () => {
	it('belong to the shared catalog only and are never changed or deleted', async () => {
		await loadBrands(`${CLONAZEPAM} | Calmafictício`);
		const doctor = await createDoctor(db);
		const [own] = await db
			.insert(medications)
			.values({ doctorId: doctor.id, name: 'Remédio Próprio 1 mg', nameSearch: 'remedio proprio 1 mg' })
			.returning();
		await expect(
			db.insert(medicationBrands).values({ medicationId: own.id, brand: 'Marca Própria', brandSearch: 'marca propria' })
		).rejects.toThrow();
		await expect(db.update(medicationBrands).set({ brand: 'Outra' })).rejects.toThrow();
		await expect(db.delete(medicationBrands)).rejects.toThrow();
		expect((await db.select().from(medicationBrands)).map((b) => b.brand)).toContain('Calmafictício');
	});
});
