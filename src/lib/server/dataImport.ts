// Importing an existing practice's records into a doctor in setup (Alex, 2026-12-23).
//
// - Only an admin imports, only into a doctor that is still in setup (before "Iniciar
//   consultório"). The page checks the profile; every function here checks the doctor again, and
//   the database refuses an import batch for a started doctor (drizzle/0013_data_import.sql).
// - The doctor the records belong to comes from the page, never from the file. Everything is
//   written with that doctor's id, so the isolation between doctors holds as for any record.
// - Every row of the file comes in, or nothing does: errors stop the whole import, warnings never
//   do. A patient is never skipped; a repeated CPF is a warning (possible duplicate).
// - The file is never stored. Confirming sends the same file again; the server checks it is the
//   one that was previewed (same SHA-256) and checks everything again before writing.
// - Imported records are ordinary records of the doctor, created by the admin, each with an
//   'import' entry in the change history, and pointing to their import batch. There is no undo.
import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { normalizeName, todayInBrazil } from '#lib/format.ts';
import type { Db } from './db';
import { auditEvents, encounters, importBatches, medications, patients, prescriptionItems, users, type ImportBatch } from './db/schema';
import { notExpired } from './auth/accounts';
import { checkTables, type ImportPlan, type Issue } from './import/check';
import { ImportFileError, readImportFiles, type UploadedFile } from './import/read';

type Tx = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

/** Issues listed on the page; the rest are only counted. */
const SHOWN_ISSUES = 200;

export type ImportPreview = {
	fileNames: string[];
	/** SHA-256 of the files, sent back on confirm to make sure the same files are imported. */
	sha256: string;
	bytes: number;
	counts: {
		patients: number;
		encounters: number;
		prescriptionItems: number;
		/** "Alteração de prescrição" entries created for medications on a day with no consultation. */
		prescriptionChanges: number;
		/** Patients whose CPF repeats in the file or matches a patient the doctor already has. */
		possibleDuplicates: number;
	};
	/** Medication names not found among the catalog or the doctor's own: registered for this doctor. */
	newMedications: string[];
	errors: Issue[];
	warnings: Issue[];
	errorCount: number;
	warningCount: number;
};

/** The import cannot happen for this account, whatever the file says. */
export type ImportRefusal = { refused: string };

const NOT_IN_SETUP = 'Só é possível importar dados para um médico em configuração, antes de iniciar o consultório.';

export function isImportRefusal(value: unknown): value is ImportRefusal {
	return typeof value === 'object' && value !== null && 'refused' in value;
}

/** A doctor that is still in setup; locked for the rest of the transaction when asked. */
async function doctorInSetup(tx: Tx, doctorId: string, lock = false) {
	const query = tx
		.select({ id: users.id, name: users.name })
		.from(users)
		.where(and(eq(users.id, doctorId), eq(users.role, 'doctor'), isNull(users.startedAt), notExpired()));
	const [doctor] = lock ? await query.for('update') : await query;
	return doctor ?? null;
}

export function filesSha256(files: UploadedFile[]): string {
	const hash = createHash('sha256');
	for (const f of [...files].filter((f) => f.bytes.length > 0).sort((a, b) => a.name.localeCompare(b.name))) {
		hash.update(f.name);
		hash.update('\0');
		hash.update(String(f.bytes.length));
		hash.update('\0');
		hash.update(f.bytes);
	}
	return hash.digest('hex');
}

type Resolved = {
	plan: ImportPlan;
	/** Patients of earlier imports referenced by code: code -> id. */
	earlierPatients: Map<string, string>;
	/** Consultations of those earlier patients by day: `${patientId}|${day}` -> encounter id. */
	earlierConsultations: Map<string, string>;
	/** Usable medications by normalized name (catalog first). */
	knownMedications: Map<string, { id: string; name: string }>;
	possibleDuplicates: Set<string>;
};

/** The checks that need the doctor's existing records. Adds errors and warnings to the plan. */
async function resolve(tx: Tx, doctorId: string, plan: ImportPlan): Promise<Resolved> {
	// Codes already used by an earlier import of this doctor
	const fileCodes = [...plan.codes];
	const taken = new Set<string>();
	for (let i = 0; i < fileCodes.length; i += 1000) {
		const rows = await tx
			.select({ code: patients.importCode })
			.from(patients)
			.where(and(eq(patients.doctorId, doctorId), inArray(patients.importCode, fileCodes.slice(i, i + 1000))));
		for (const r of rows) if (r.code) taken.add(r.code);
	}
	for (const p of plan.patients) {
		if (taken.has(p.code)) {
			plan.errors.push({ source: p.source, line: p.line, message: `O código ${p.code} já foi usado numa importação anterior deste médico.` });
		}
	}

	// References to patients that are not in this file: they must come from an earlier import
	const external = new Set<string>();
	for (const r of [...plan.encounters, ...plan.items]) if (!plan.codes.has(r.patientCode)) external.add(r.patientCode);
	const earlierPatients = new Map<string, string>();
	const externalList = [...external];
	for (let i = 0; i < externalList.length; i += 1000) {
		const rows = await tx
			.select({ id: patients.id, code: patients.importCode })
			.from(patients)
			.where(
				and(eq(patients.doctorId, doctorId), isNull(patients.deletedAt), inArray(patients.importCode, externalList.slice(i, i + 1000)))
			);
		for (const r of rows) if (r.code) earlierPatients.set(r.code, r.id);
	}
	for (const r of [...plan.encounters, ...plan.items]) {
		if (!plan.codes.has(r.patientCode) && !earlierPatients.has(r.patientCode)) {
			plan.errors.push({
				source: r.source,
				line: r.line,
				message: `O paciente de código ${r.patientCode} não está na aba Pacientes nem numa importação anterior.`
			});
		}
	}
	const earlierConsultations = new Map<string, string>();
	const earlierIds = [...earlierPatients.values()];
	for (let i = 0; i < earlierIds.length; i += 1000) {
		const rows = await tx
			.select({ id: encounters.id, patientId: encounters.patientId, occurredOn: encounters.occurredOn })
			.from(encounters)
			.where(
				and(
					eq(encounters.doctorId, doctorId),
					inArray(encounters.patientId, earlierIds.slice(i, i + 1000)),
					isNull(encounters.deletedAt)
				)
			)
			.orderBy(encounters.createdAt);
		for (const r of rows) {
			const key = `${r.patientId}|${r.occurredOn}`;
			if (!earlierConsultations.has(key)) earlierConsultations.set(key, r.id);
		}
	}

	// CPFs that match a patient the doctor already has (from an earlier import)
	const possibleDuplicates = new Set<string>();
	const seen = new Map<string, number>();
	for (const p of plan.patients) if (p.cpf) seen.set(p.cpf, (seen.get(p.cpf) ?? 0) + 1);
	for (const p of plan.patients) if (p.cpf && seen.get(p.cpf)! > 1) possibleDuplicates.add(p.code);
	const cpfs = [...seen.keys()];
	for (let i = 0; i < cpfs.length; i += 1000) {
		const rows = await tx
			.select({ cpf: patients.cpf, name: patients.name })
			.from(patients)
			.where(and(eq(patients.doctorId, doctorId), isNull(patients.deletedAt), inArray(patients.cpf, cpfs.slice(i, i + 1000))));
		const byCpf = new Map(rows.map((r) => [r.cpf!, r.name]));
		for (const p of plan.patients) {
			const existing = p.cpf ? byCpf.get(p.cpf) : undefined;
			if (existing !== undefined) {
				possibleDuplicates.add(p.code);
				plan.warnings.push({
					source: p.source,
					line: p.line,
					message: `CPF igual ao de ${existing}, que já está neste médico. O paciente entra assim mesmo, marcado como possível duplicado.`
				});
			}
		}
	}

	// Medications: the catalog first, then the doctor's own (same order as when prescribing)
	const knownMedications = new Map<string, { id: string; name: string }>();
	const meds = await tx
		.select({ id: medications.id, name: medications.name, nameSearch: medications.nameSearch, doctorId: medications.doctorId })
		.from(medications)
		.where(or(isNull(medications.doctorId), eq(medications.doctorId, doctorId)))
		.orderBy(sql`${medications.doctorId} nulls first`);
	for (const m of meds) if (!knownMedications.has(m.nameSearch)) knownMedications.set(m.nameSearch, { id: m.id, name: m.name });

	return { plan, earlierPatients, earlierConsultations, knownMedications, possibleDuplicates };
}

/** The days that need an "Alteração de prescrição": a medication starts or stops and there is no consultation. */
function prescriptionChangeDays(r: Resolved): Set<string> {
	const consultationDays = new Set<string>();
	for (const e of r.plan.encounters) consultationDays.add(`${e.patientCode}|${e.occurredOn}`);
	const days = new Set<string>();
	for (const item of r.plan.items) {
		for (const day of [item.startedOn, item.stoppedOn]) {
			if (!day) continue;
			const key = `${item.patientCode}|${day}`;
			if (consultationDays.has(key)) continue;
			const earlierId = r.earlierPatients.get(item.patientCode);
			if (earlierId && r.earlierConsultations.has(`${earlierId}|${day}`)) continue;
			days.add(key);
		}
	}
	return days;
}

function toPreview(files: UploadedFile[], r: Resolved | null, fileError?: string): ImportPreview {
	const real = files.filter((f) => f.bytes.length > 0);
	const base = {
		fileNames: real.map((f) => f.name),
		sha256: filesSha256(files),
		bytes: real.reduce((s, f) => s + f.bytes.length, 0)
	};
	if (!r) {
		return {
			...base,
			counts: { patients: 0, encounters: 0, prescriptionItems: 0, prescriptionChanges: 0, possibleDuplicates: 0 },
			newMedications: [],
			errors: [{ source: real[0]?.name ?? 'Arquivo', line: null, message: fileError ?? 'Arquivo inválido.' }],
			warnings: [],
			errorCount: 1,
			warningCount: 0
		};
	}
	const byLine = (a: Issue, b: Issue) => a.source.localeCompare(b.source) || (a.line ?? 0) - (b.line ?? 0);
	const newMedications = [...new Set(r.plan.items.filter((i) => !r.knownMedications.has(normalizeName(i.name))).map((i) => normalizeName(i.name)))]
		.map((key) => r.plan.items.find((i) => normalizeName(i.name) === key)!.name)
		.sort((a, b) => a.localeCompare(b, 'pt-BR'));
	return {
		...base,
		counts: {
			patients: r.plan.patients.length,
			encounters: r.plan.encounters.length,
			prescriptionItems: r.plan.items.length,
			prescriptionChanges: prescriptionChangeDays(r).size,
			possibleDuplicates: r.possibleDuplicates.size
		},
		newMedications,
		errors: [...r.plan.errors].sort(byLine).slice(0, SHOWN_ISSUES),
		warnings: [...r.plan.warnings].sort(byLine).slice(0, SHOWN_ISSUES),
		errorCount: r.plan.errors.length,
		warningCount: r.plan.warnings.length
	};
}

async function readAndResolve(tx: Tx, doctorId: string, files: UploadedFile[], today: string) {
	try {
		const tables = await readImportFiles(files);
		const plan = checkTables(tables, today);
		return { resolved: await resolve(tx, doctorId, plan) };
	} catch (e) {
		if (e instanceof ImportFileError) return { fileError: e.message };
		throw e;
	}
}

/** Reads and checks the files without writing anything: what the page shows before confirming. */
export async function previewImport(
	db: Db,
	doctorId: string,
	files: UploadedFile[],
	today = todayInBrazil()
): Promise<ImportPreview | ImportRefusal> {
	if (!(await doctorInSetup(db, doctorId))) return { refused: NOT_IN_SETUP };
	const { resolved, fileError } = await readAndResolve(db, doctorId, files, today);
	return toPreview(files, resolved ?? null, fileError);
}

export type ImportResult = { batch: ImportBatch } | { preview: ImportPreview } | ImportRefusal | { changed: true };

/** Inserts rows in chunks, under PostgreSQL's limit of parameters per statement. */
async function insertChunks<T>(rows: T[], size: number, insert: (chunk: T[]) => Promise<unknown>) {
	for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
}

/**
 * Imports the files for good, after checking everything again. `expectedSha256` is the preview's:
 * different files are refused ({ changed: true }). With any error, nothing is written and the
 * new preview comes back.
 */
export async function commitImport(
	db: Db,
	adminId: string,
	doctorId: string,
	files: UploadedFile[],
	expectedSha256: string,
	today = todayInBrazil()
): Promise<ImportResult> {
	if (filesSha256(files) !== expectedSha256) return { changed: true };
	return db.transaction(async (tx) => {
		// Locks the doctor: "Iniciar consultório" waits for the import, and two imports run one after the other
		if (!(await doctorInSetup(tx, doctorId, true))) return { refused: NOT_IN_SETUP };
		const { resolved: r, fileError } = await readAndResolve(tx, doctorId, files, today);
		if (!r || r.plan.errors.length > 0) return { preview: toPreview(files, r ?? null, fileError) };
		const { plan } = r;
		const real = files.filter((f) => f.bytes.length > 0);
		const changeDays = prescriptionChangeDays(r);

		const [batch] = await tx
			.insert(importBatches)
			.values({
				doctorId,
				createdBy: adminId,
				fileName: real.map((f) => f.name).join(', ').slice(0, 500),
				fileSha256: expectedSha256,
				fileBytes: real.reduce((s, f) => s + f.bytes.length, 0),
				patients: plan.patients.length,
				encounters: plan.encounters.length + changeDays.size,
				prescriptionItems: plan.items.length
			})
			.returning();
		const audit: { actorId: string; entity: 'patient' | 'encounter' | 'prescription_item'; entityId: string; action: 'import' }[] = [];
		// Created in file order: the patient list and same-day entries keep the order of the file
		const start = Date.now();
		let tick = 0;
		const nextTime = () => new Date(start + tick++);
		const common = { doctorId, importBatchId: batch.id, createdBy: adminId, updatedBy: adminId };

		// Patients
		const patientIds = new Map<string, string>(r.earlierPatients);
		const patientRows = plan.patients.map((p) => {
			const id = randomUUID();
			patientIds.set(p.code, id);
			audit.push({ actorId: adminId, entity: 'patient', entityId: id, action: 'import' });
			const at = nextTime();
			return {
				id,
				...common,
				name: p.name,
				nameSearch: normalizeName(p.name),
				birthDate: p.birthDate,
				cpf: p.cpf,
				phones: p.phones,
				address: p.address,
				note: p.note,
				importCode: p.code,
				createdAt: at,
				updatedAt: at
			};
		});
		await insertChunks(patientRows, 1000, (chunk) => tx.insert(patients).values(chunk));

		// Consultations, then the prescription changes for days without one
		const encounterAt = new Map<string, string>(); // `${code}|${day}` -> encounter id (first of the day)
		const codeOf = new Map([...r.earlierPatients].map(([code, id]) => [id, code]));
		for (const [key, id] of r.earlierConsultations) {
			const [patientId, day] = key.split('|');
			encounterAt.set(`${codeOf.get(patientId)}|${day}`, id);
		}
		const encounterRows: (typeof encounters.$inferInsert)[] = [];
		for (const e of plan.encounters) {
			const id = randomUUID();
			const key = `${e.patientCode}|${e.occurredOn}`;
			if (!encounterAt.has(key)) encounterAt.set(key, id);
			const at = nextTime();
			encounterRows.push({ id, ...common, patientId: patientIds.get(e.patientCode)!, occurredOn: e.occurredOn, note: e.note, kind: 'consultation', createdAt: at, updatedAt: at });
		}
		for (const key of changeDays) {
			const [code, day] = [key.slice(0, key.lastIndexOf('|')), key.slice(key.lastIndexOf('|') + 1)];
			const id = randomUUID();
			encounterAt.set(key, id);
			const at = nextTime();
			encounterRows.push({ id, ...common, patientId: patientIds.get(code)!, occurredOn: day, note: '', kind: 'prescription_change', createdAt: at, updatedAt: at });
		}
		for (const e of encounterRows) audit.push({ actorId: adminId, entity: 'encounter', entityId: e.id!, action: 'import' });
		await insertChunks(encounterRows, 1000, (chunk) => tx.insert(encounters).values(chunk));

		// Medications not known yet are registered for this doctor only
		const missing = new Map<string, string>();
		for (const item of plan.items) {
			const key = normalizeName(item.name);
			if (!r.knownMedications.has(key) && !missing.has(key)) missing.set(key, item.name);
		}
		if (missing.size > 0) {
			await insertChunks([...missing], 1000, (chunk) =>
				tx
					.insert(medications)
					.values(chunk.map(([nameSearch, name]) => ({ doctorId, name, nameSearch })))
					.onConflictDoNothing()
			);
			const created = await tx
				.select({ id: medications.id, name: medications.name, nameSearch: medications.nameSearch })
				.from(medications)
				.where(and(eq(medications.doctorId, doctorId), inArray(medications.nameSearch, [...missing.keys()])));
			for (const m of created) r.knownMedications.set(m.nameSearch, { id: m.id, name: m.name });
		}

		// Prescription items
		const itemRows = plan.items.map((item) => {
			const id = randomUUID();
			const medication = r.knownMedications.get(normalizeName(item.name))!;
			audit.push({ actorId: adminId, entity: 'prescription_item', entityId: id, action: 'import' });
			const at = nextTime();
			return {
				id,
				...common,
				patientId: patientIds.get(item.patientCode)!,
				medicationId: medication.id,
				medicationName: medication.name,
				dosage: item.dosage,
				fromOtherDoctor: item.otherDoctorName !== null,
				otherDoctorName: item.otherDoctorName,
				startedEncounterId: encounterAt.get(`${item.patientCode}|${item.startedOn}`)!,
				stoppedEncounterId: item.stoppedOn ? encounterAt.get(`${item.patientCode}|${item.stoppedOn}`)! : null,
				createdAt: at,
				updatedAt: at
			};
		});
		await insertChunks(itemRows, 1000, (chunk) => tx.insert(prescriptionItems).values(chunk));

		await insertChunks(audit, 5000, (chunk) => tx.insert(auditEvents).values(chunk));
		await tx.insert(auditEvents).values({
			actorId: adminId,
			entity: 'user',
			entityId: doctorId,
			action: 'import',
			before: { batchId: batch.id, fileName: batch.fileName, patients: batch.patients, encounters: batch.encounters, prescriptionItems: batch.prescriptionItems }
		});
		return { batch };
	});
}

/** The doctor's imports, newest first, with the name of the admin who made each one. */
export async function listImports(db: Db, doctorId: string) {
	return db
		.select({
			id: importBatches.id,
			fileName: importBatches.fileName,
			fileBytes: importBatches.fileBytes,
			patients: importBatches.patients,
			encounters: importBatches.encounters,
			prescriptionItems: importBatches.prescriptionItems,
			createdAt: importBatches.createdAt,
			adminName: users.name
		})
		.from(importBatches)
		.innerJoin(users, eq(users.id, importBatches.createdBy))
		.where(eq(importBatches.doctorId, doctorId))
		.orderBy(desc(importBatches.createdAt));
}
