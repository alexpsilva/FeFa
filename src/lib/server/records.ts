// Patient and encounter records. Every function takes the signed-in doctor's id and only ever
// reads or changes that doctor's records: a guessed id from another doctor behaves like a
// record that does not exist. Soft-deleted records are hidden everywhere.
import { and, asc, count, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { digitsOnly, normalizeName } from '#lib/format.ts';
import type { Db } from './db';
import { auditEvents, encounters, patients, users, type Encounter, type Patient } from './db/schema';
import {
	applyPrescription,
	checkPrescriptionOrder,
	emptyPrescription,
	PrescriptionError,
	prescriptionDeletionImpact,
	undoPrescriptionOf,
	type PrescriptionInput
} from './prescriptions';

export const PAGE_SIZE = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);

export type PatientInput = {
	name: string;
	birthDate: string | null;
	cpf: string | null;
	phones: string[];
	address: string | null;
	note: string | null;
};

export type EncounterKind = 'consultation' | 'prescription_change';

/** kind is set when the entry is created and never changes; a prescription change has no note. */
export type EncounterInput = { occurredOn: string; note: string; kind?: EncounterKind };

/** The edit was based on an older version: someone saved the record in the meantime. */
export type Conflict = { conflict: true; current: Date };

/** The prescription part of an encounter could not be saved; nothing was saved. */
export type PrescriptionRefusal = { prescriptionError: string };

export function isPrescriptionRefusal(value: unknown): value is PrescriptionRefusal {
	return typeof value === 'object' && value !== null && 'prescriptionError' in value;
}

/** Runs a transaction, turning a PrescriptionError into a refusal (the transaction rolls back). */
async function withPrescription<T>(run: () => Promise<T>): Promise<T | PrescriptionRefusal> {
	try {
		return await run();
	} catch (e) {
		if (e instanceof PrescriptionError) return { prescriptionError: e.message };
		throw e;
	}
}

function snapshotPatient(p: Patient) {
	return {
		name: p.name,
		birthDate: p.birthDate,
		cpf: p.cpf,
		phones: p.phones,
		address: p.address,
		note: p.note,
		updatedAt: p.updatedAt.toISOString(),
		updatedBy: p.updatedBy
	};
}

function snapshotEncounter(e: Encounter) {
	return {
		occurredOn: e.occurredOn,
		note: e.note,
		updatedAt: e.updatedAt.toISOString(),
		updatedBy: e.updatedBy
	};
}

const visiblePatient = (doctorId: string) =>
	and(eq(patients.doctorId, doctorId), isNull(patients.deletedAt));

function escapeLike(value: string) {
	return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// ---------------------------------------------------------------------------------------------
// Patients

/** Characters of the patient's notes sent to the list, which shows them on one cropped line. */
const NOTE_PREVIEW_CHARS = 240;

export async function listPatients(
	db: Db,
	doctorId: string,
	{ query = '', page = 1, pageSize = PAGE_SIZE }: { query?: string; page?: number; pageSize?: number } = {}
) {
	const conditions: SQL[] = [visiblePatient(doctorId)!];
	const term = normalizeName(query);
	const digits = digitsOnly(query);
	if (term) {
		const byName = ilike(patients.nameSearch, `%${escapeLike(term)}%`);
		// A query that is mostly digits can also be a CPF or a phone number
		const looksNumeric = digits.length >= 3 && digits.length >= query.replace(/\s/g, '').length - 3;
		conditions.push(
			looksNumeric
				? or(
						byName,
						sql`${patients.cpf} like ${escapeLike(digits) + '%'}`,
						sql`exists (select 1 from unnest(${patients.phones}) p where regexp_replace(p, '\\D', '', 'g') like ${'%' + escapeLike(digits) + '%'})`
					)!
				: byName
		);
	}
	const where = and(...conditions);
	const lastEncounter = sql<string | null>`(
		select max(e.occurred_on)::text from encounters e
		where e.patient_id = "patients"."id" and e.deleted_at is null
	)`;

	const [items, [{ total }]] = await Promise.all([
		db
			.select({
				id: patients.id,
				name: patients.name,
				birthDate: patients.birthDate,
				// The list shows what identifies the patient (name, age, notes); CPF and phones stay
				// searchable but are not sent. Only the start of the notes is needed for one line.
				notePreview: sql<string | null>`left(${patients.note}, ${NOTE_PREVIEW_CHARS})`,
				lastEncounterOn: lastEncounter
			})
			.from(patients)
			.where(where)
			.orderBy(...(term ? [asc(patients.nameSearch)] : [desc(patients.updatedAt)]), asc(patients.id))
			.limit(pageSize)
			.offset((Math.max(page, 1) - 1) * pageSize),
		db.select({ total: count() }).from(patients).where(where)
	]);

	return { items, total, page, pageSize };
}

export async function getPatient(db: Db, doctorId: string, patientId: string) {
	if (!isUuid(patientId)) return null;
	const [patient] = await db
		.select()
		.from(patients)
		.where(and(eq(patients.id, patientId), visiblePatient(doctorId)));
	return patient ?? null;
}

/** Same name (ignoring case and accents) or same CPF. A warning for the doctor, never a block. */
export async function findPossibleDuplicates(
	db: Db,
	doctorId: string,
	{ name, cpf }: { name: string; cpf: string | null },
	excludeId?: string
) {
	const matches: SQL[] = [eq(patients.nameSearch, normalizeName(name))];
	if (cpf) matches.push(eq(patients.cpf, digitsOnly(cpf)));
	const conditions = [visiblePatient(doctorId)!, or(...matches)!];
	if (excludeId) conditions.push(sql`${patients.id} <> ${excludeId}`);
	return db
		.select({ id: patients.id, name: patients.name, birthDate: patients.birthDate, cpf: patients.cpf })
		.from(patients)
		.where(and(...conditions))
		.orderBy(asc(patients.createdAt))
		.limit(10);
}

/**
 * Other patients of the same doctor with the same CPF: shown on the patient's page as possible
 * duplicates (an import brings every row in, even with a repeated CPF: Alex, 2026-12-23).
 */
export async function sameCpfPatients(db: Db, doctorId: string, patient: { id: string; cpf: string | null }) {
	if (!patient.cpf) return [];
	return db
		.select({ id: patients.id, name: patients.name })
		.from(patients)
		.where(and(visiblePatient(doctorId), eq(patients.cpf, patient.cpf), sql`${patients.id} <> ${patient.id}`))
		.orderBy(asc(patients.createdAt))
		.limit(10);
}

function patientValues(input: PatientInput) {
	return {
		name: input.name.trim(),
		nameSearch: normalizeName(input.name),
		birthDate: input.birthDate || null,
		cpf: input.cpf ? digitsOnly(input.cpf) : null,
		phones: input.phones.map((p) => p.trim()).filter(Boolean),
		address: input.address?.trim() || null,
		note: input.note?.trim() ? input.note : null
	};
}

export async function createPatient(db: Db, doctorId: string, input: PatientInput) {
	return db.transaction(async (tx) => {
		const [patient] = await tx
			.insert(patients)
			.values({ ...patientValues(input), doctorId, createdBy: doctorId, updatedBy: doctorId })
			.returning();
		await tx
			.insert(auditEvents)
			.values({ actorId: doctorId, entity: 'patient', entityId: patient.id, action: 'create' });
		return patient;
	});
}

export async function updatePatient(
	db: Db,
	doctorId: string,
	patientId: string,
	input: PatientInput,
	expectedUpdatedAt?: string
): Promise<Patient | Conflict | null> {
	if (!isUuid(patientId)) return null;
	return db.transaction(async (tx) => {
		const [current] = await tx
			.select()
			.from(patients)
			.where(and(eq(patients.id, patientId), visiblePatient(doctorId)))
			.for('update');
		if (!current) return null;
		if (expectedUpdatedAt && current.updatedAt.toISOString() !== expectedUpdatedAt) {
			return { conflict: true, current: current.updatedAt } as const;
		}
		const [updated] = await tx
			.update(patients)
			.set({ ...patientValues(input), updatedAt: new Date(), updatedBy: doctorId })
			.where(eq(patients.id, patientId))
			.returning();
		await tx.insert(auditEvents).values({
			actorId: doctorId,
			entity: 'patient',
			entityId: patientId,
			action: 'update',
			before: snapshotPatient(current)
		});
		return updated;
	});
}

/** Hides the patient and, with it, their encounters. The record is kept and can be restored. */
export async function softDeletePatient(db: Db, doctorId: string, patientId: string): Promise<boolean> {
	if (!isUuid(patientId)) return false;
	return db.transaction(async (tx) => {
		const [deleted] = await tx
			.update(patients)
			.set({ deletedAt: new Date(), deletedBy: doctorId })
			.where(and(eq(patients.id, patientId), visiblePatient(doctorId)))
			.returning({ id: patients.id });
		if (!deleted) return false;
		await tx
			.insert(auditEvents)
			.values({ actorId: doctorId, entity: 'patient', entityId: patientId, action: 'delete' });
		return true;
	});
}

// ---------------------------------------------------------------------------------------------
// Encounters

const visibleEncounter = (doctorId: string, patientId: string) =>
	and(eq(encounters.doctorId, doctorId), eq(encounters.patientId, patientId), isNull(encounters.deletedAt));

export async function listEncounters(
	db: Db,
	doctorId: string,
	patientId: string,
	{ order = 'desc', page = 1, pageSize = PAGE_SIZE }: { order?: 'asc' | 'desc'; page?: number; pageSize?: number } = {}
) {
	const patient = await getPatient(db, doctorId, patientId);
	if (!patient) return null;
	const where = visibleEncounter(doctorId, patientId);
	const direction = order === 'asc' ? asc : desc;
	const [items, [{ total }]] = await Promise.all([
		db
			.select({
				id: encounters.id,
				occurredOn: encounters.occurredOn,
				note: encounters.note,
				kind: encounters.kind,
				createdAt: encounters.createdAt,
				updatedAt: encounters.updatedAt
			})
			.from(encounters)
			.where(where)
			.orderBy(direction(encounters.occurredOn), direction(encounters.createdAt))
			.limit(pageSize)
			.offset((Math.max(page, 1) - 1) * pageSize),
		db.select({ total: count() }).from(encounters).where(where)
	]);
	return { items, total, page, pageSize };
}

export async function getEncounter(db: Db, doctorId: string, patientId: string, encounterId: string) {
	if (!isUuid(encounterId) || !(await getPatient(db, doctorId, patientId))) return null;
	const [encounter] = await db
		.select()
		.from(encounters)
		.where(and(eq(encounters.id, encounterId), visibleEncounter(doctorId, patientId)));
	return encounter ?? null;
}

export async function createEncounter(
	db: Db,
	doctorId: string,
	patientId: string,
	input: EncounterInput,
	prescription: PrescriptionInput = emptyPrescription()
): Promise<Encounter | PrescriptionRefusal | null> {
	if (!(await getPatient(db, doctorId, patientId))) return null;
	return withPrescription(() =>
		db.transaction(async (tx) => {
			const [encounter] = await tx
				.insert(encounters)
				.values({
					doctorId,
					patientId,
					occurredOn: input.occurredOn,
					note: input.kind === 'prescription_change' ? '' : input.note,
					kind: input.kind ?? 'consultation',
					createdBy: doctorId,
					updatedBy: doctorId
				})
				.returning();
			await tx
				.insert(auditEvents)
				.values({ actorId: doctorId, entity: 'encounter', entityId: encounter.id, action: 'create' });
			await applyPrescription(tx, doctorId, patientId, encounter, prescription);
			// Recently attended patients come first in the patient list
			await tx.update(patients).set({ updatedAt: new Date() }).where(eq(patients.id, patientId));
			return encounter;
		})
	);
}

export async function updateEncounter(
	db: Db,
	doctorId: string,
	patientId: string,
	encounterId: string,
	input: EncounterInput,
	expectedUpdatedAt?: string,
	prescription: PrescriptionInput = emptyPrescription()
): Promise<Encounter | Conflict | PrescriptionRefusal | null> {
	if (!isUuid(encounterId) || !(await getPatient(db, doctorId, patientId))) return null;
	return withPrescription(() =>
		db.transaction(async (tx) => {
			const [current] = await tx
				.select()
				.from(encounters)
				.where(and(eq(encounters.id, encounterId), visibleEncounter(doctorId, patientId)))
				.for('update');
			if (!current) return null;
			if (expectedUpdatedAt && current.updatedAt.toISOString() !== expectedUpdatedAt) {
				return { conflict: true, current: current.updatedAt } as const;
			}
			// A prescription change stays one: it never gets a note
			if (current.kind === 'prescription_change') input = { ...input, note: '' };
			const textChanged = current.note !== input.note || current.occurredOn !== input.occurredOn;
			let updated = current;
			if (textChanged) {
				[updated] = await tx
					.update(encounters)
					.set({ occurredOn: input.occurredOn, note: input.note, updatedAt: new Date(), updatedBy: doctorId })
					.where(eq(encounters.id, encounterId))
					.returning();
				await tx.insert(auditEvents).values({
					actorId: doctorId,
					entity: 'encounter',
					entityId: encounterId,
					action: 'update',
					before: snapshotEncounter(current)
				});
			}
			const prescriptionChanged = await applyPrescription(tx, doctorId, patientId, updated, prescription);
			if (current.occurredOn !== input.occurredOn) await checkPrescriptionOrder(tx, doctorId, patientId);
			if (prescriptionChanged && !textChanged) {
				// Other open copies of this encounter must notice the change
				[updated] = await tx
					.update(encounters)
					.set({ updatedAt: new Date(), updatedBy: doctorId })
					.where(eq(encounters.id, encounterId))
					.returning();
			}
			return updated;
		})
	);
}

/** A later encounter already changed medications this encounter started. */
export type DeletionBlocked = { blockedBy: { medicationName: string; occurredOn: string }[] };

export function isDeletionBlocked(value: unknown): value is DeletionBlocked {
	return typeof value === 'object' && value !== null && 'blockedBy' in value;
}

/**
 * Soft-deletes an encounter and undoes what it changed in the prescription. Refused while a later
 * encounter builds on those changes. For the doctor the deletion is final; the rows are kept.
 */
export async function softDeleteEncounter(
	db: Db,
	doctorId: string,
	patientId: string,
	encounterId: string
): Promise<boolean | DeletionBlocked> {
	if (!isUuid(encounterId) || !(await getPatient(db, doctorId, patientId))) return false;
	return db.transaction(async (tx) => {
		await tx
			.select({ id: patients.id })
			.from(patients)
			.where(and(eq(patients.id, patientId), eq(patients.doctorId, doctorId)))
			.for('update');
		const [found] = await tx
			.select({ id: encounters.id })
			.from(encounters)
			.where(and(eq(encounters.id, encounterId), visibleEncounter(doctorId, patientId)));
		if (!found) return false;
		const { blockers } = await prescriptionDeletionImpact(tx, doctorId, patientId, encounterId);
		if (blockers.length > 0) return { blockedBy: blockers };
		await undoPrescriptionOf(tx, doctorId, patientId, encounterId);
		await tx.update(encounters).set({ deletedAt: new Date(), deletedBy: doctorId }).where(eq(encounters.id, encounterId));
		await tx
			.insert(auditEvents)
			.values({ actorId: doctorId, entity: 'encounter', entityId: encounterId, action: 'delete' });
		return true;
	});
}

/** Earlier versions of an encounter, newest change first, with who changed it. */
export async function listEncounterChanges(db: Db, doctorId: string, patientId: string, encounterId: string) {
	if (!(await getEncounter(db, doctorId, patientId, encounterId))) return null;
	return db
		.select({
			at: auditEvents.at,
			action: auditEvents.action,
			before: auditEvents.before,
			actorName: users.name
		})
		.from(auditEvents)
		.innerJoin(users, eq(users.id, auditEvents.actorId))
		.where(and(eq(auditEvents.entity, 'encounter'), eq(auditEvents.entityId, encounterId)))
		.orderBy(desc(auditEvents.at));
}

export function isConflict(value: unknown): value is Conflict {
	return typeof value === 'object' && value !== null && 'conflict' in value;
}
