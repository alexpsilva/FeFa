// Prescription items and the medication catalog. Like records.ts, every function takes the
// signed-in doctor's id and only reads or changes that doctor's data. The shared catalog (rows
// with no doctor) is read-only; medications a doctor registers are visible to that doctor only.
// The database enforces the same boundary (see drizzle/0001_prescription.sql).
import { and, asc, eq, exists, inArray, isNull, not, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { normalizeName } from '#lib/format.ts';
import {
	changesAt,
	encounterPrescription,
	itemsOutOfOrder,
	prescriptionBefore,
	type EncounterChanges,
	type Timeline,
	type TimelineItem
} from '#lib/prescription.ts';
import type { Db } from './db';
import { notExpired } from './auth/accounts';
import type { PrescriptionFormValues } from './forms';
import {
	auditEvents,
	encounters,
	medicationBrands,
	medications,
	patients,
	prescriptionItems,
	users,
	type PrescriptionItem
} from './db/schema';

/** Either the main connection or a transaction. */
type Tx = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

export type ItemFields = {
	medicationName: string;
	/** The medication picked in the suggestions, if any. Ignored unless the doctor may use it. */
	medicationId: string | null;
	dosage: string | null;
	endsOn: string | null;
	fromOtherDoctor: boolean;
	otherDoctorName: string | null;
};

/** What an encounter does to the prescription, as submitted from the encounter form. */
export type PrescriptionInput = {
	/** The items the patient arrived with. Items left out stay as they are. */
	current: { itemId: string; action: 'keep' | 'change' | 'stop'; replacement: ItemFields | null }[];
	/** Medications started at this encounter: new rows, or rows saved earlier (with their id). */
	added: { itemId: string | null; remove: boolean; fields: ItemFields }[];
};

export const emptyPrescription = (): PrescriptionInput => ({ current: [], added: [] });

/** A prescription change that cannot be saved; the message is shown to the doctor. */
export class PrescriptionError extends Error {}

const SUGGESTION_LIMIT = 8;

function escapeLike(value: string) {
	return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Visible to this doctor: the shared catalog and the doctor's own medications. */
const usableMedication = (doctorId: string) => or(isNull(medications.doctorId), eq(medications.doctorId, doctorId));

// ---------------------------------------------------------------------------------------------
// Medication catalog

/**
 * Suggestions for the medication field: names or brand names that start with the text first.
 * Brand names exist only for the shared catalog; a suggestion found by its brand carries that
 * brand so the field can show it, but picking it records the catalog (generic) name. A doctor's
 * own medication with the same name as a catalog one is left out, so the name appears once. The
 * same query checks that the account is an active doctor, so this read needs no separate account
 * lookup (see hooks.server.ts): a deactivated account gets no suggestions.
 */
export async function searchMedications(
	db: Db,
	doctorId: string,
	query: string
): Promise<{ id: string; name: string; brand: string | null }[]> {
	const q = normalizeName(query);
	if (!q) return [];
	const pattern = `%${escapeLike(q)}%`;
	const prefix = `${escapeLike(q)}%`;
	const activeDoctor = exists(
		db
			.select({ one: sql`1` })
			.from(users)
			.where(and(eq(users.id, doctorId), eq(users.role, 'doctor'), eq(users.active, true), notExpired()))
	);
	const brandMatch = (like: string) =>
		db
			.select({ one: sql`1` })
			.from(medicationBrands)
			.where(and(eq(medicationBrands.medicationId, medications.id), sql`${medicationBrands.brandSearch} like ${like}`));
	const catalog = alias(medications, 'catalog');
	const sameAsCatalog = exists(
		db
			.select({ one: sql`1` })
			.from(catalog)
			.where(and(isNull(catalog.doctorId), eq(catalog.nameSearch, medications.nameSearch)))
	);
	const nameMatches = sql`${medications.nameSearch} like ${pattern}`;
	return db
		.select({
			id: medications.id,
			name: medications.name,
			// Table-qualified by hand: in a select list Drizzle writes columns without their table.
			brand: sql<string | null>`case when "medications"."name_search" like ${pattern} then null else (
				select b."brand" from "medication_brands" b
				where b."medication_id" = "medications"."id" and b."brand_search" like ${pattern}
				order by case when b."brand_search" like ${prefix} then 0 else 1 end, b."brand_search"
				limit 1
			) end`
		})
		.from(medications)
		.where(
			and(
				activeDoctor,
				usableMedication(doctorId),
				or(isNull(medications.doctorId), not(sameAsCatalog)),
				or(nameMatches, exists(brandMatch(pattern)))
			)
		)
		.orderBy(
			sql`case when ${medications.nameSearch} like ${prefix} then 0 when ${exists(brandMatch(prefix))} then 1 else 2 end`,
			// Strengths in numeric order: "50 mg" before "100 mg"
			sql`substring(${medications.nameSearch} from '^[^0-9]*')`,
			sql`replace(replace(substring(${medications.nameSearch} from '[0-9][0-9.,]*'), '.', ''), ',', '.')::numeric nulls first`,
			asc(medications.nameSearch)
		)
		.limit(SUGGESTION_LIMIT);
}

/**
 * The medication to record for a typed name: the picked suggestion when it is one this doctor may
 * use and still matches the text, otherwise a usable medication with the same name, otherwise a
 * new medication registered for this doctor only.
 */
async function resolveMedication(tx: Tx, doctorId: string, name: string, pickedId: string | null) {
	const key = normalizeName(name);
	if (pickedId) {
		const [picked] = await tx
			.select({ id: medications.id, name: medications.name, nameSearch: medications.nameSearch })
			.from(medications)
			.where(and(eq(medications.id, pickedId), usableMedication(doctorId)));
		if (picked && picked.nameSearch === key) return { id: picked.id, name: picked.name };
	}
	const [existing] = await tx
		.select({ id: medications.id, name: medications.name })
		.from(medications)
		.where(and(eq(medications.nameSearch, key), usableMedication(doctorId)))
		.orderBy(sql`${medications.doctorId} nulls first`)
		.limit(1);
	if (existing) return existing;
	const [created] = await tx
		.insert(medications)
		.values({ doctorId, name: name.trim(), nameSearch: key })
		.onConflictDoNothing()
		.returning({ id: medications.id, name: medications.name });
	if (created) return created;
	const [raced] = await tx
		.select({ id: medications.id, name: medications.name })
		.from(medications)
		.where(and(eq(medications.nameSearch, key), eq(medications.doctorId, doctorId)));
	return raced;
}

// ---------------------------------------------------------------------------------------------
// Reading a patient's prescription

/**
 * The patient's encounters and prescription items, for the rules in #lib/prescription.ts.
 * Returns empty lists for a patient that is not this doctor's.
 */
export async function loadTimeline(db: Tx, doctorId: string, patientId: string): Promise<Timeline> {
	const encounterRows = await db
		.select({ id: encounters.id, occurredOn: encounters.occurredOn, createdAt: encounters.createdAt, kind: encounters.kind })
		.from(encounters)
		.innerJoin(patients, eq(patients.id, encounters.patientId))
		.where(
			and(
				eq(encounters.doctorId, doctorId),
				eq(encounters.patientId, patientId),
				isNull(encounters.deletedAt),
				eq(patients.doctorId, doctorId),
				isNull(patients.deletedAt)
			)
		);
	if (encounterRows.length === 0) return { encounters: [], items: [] };
	const visible = new Set(encounterRows.map((e) => e.id));
	const itemRows = await db
		.select()
		.from(prescriptionItems)
		.where(
			and(
				eq(prescriptionItems.doctorId, doctorId),
				eq(prescriptionItems.patientId, patientId),
				isNull(prescriptionItems.deletedAt)
			)
		);
	const items = itemRows
		.filter((i) => visible.has(i.startedEncounterId))
		.map((i) => ({
			...toTimelineItem(i),
			// A stop recorded by an encounter that is no longer visible does not count
			stoppedEncounterId: i.stoppedEncounterId && visible.has(i.stoppedEncounterId) ? i.stoppedEncounterId : null
		}));
	return { encounters: encounterRows, items };
}

function toTimelineItem(i: PrescriptionItem): TimelineItem {
	return {
		id: i.id,
		medicationId: i.medicationId,
		medicationName: i.medicationName,
		dosage: i.dosage,
		endsOn: i.endsOn,
		fromOtherDoctor: i.fromOtherDoctor,
		otherDoctorName: i.otherDoctorName,
		startedEncounterId: i.startedEncounterId,
		stoppedEncounterId: i.stoppedEncounterId,
		replacesId: i.replacesId
	};
}

// ---------------------------------------------------------------------------------------------
// Changing the prescription from an encounter

function snapshotItem(i: PrescriptionItem) {
	return {
		medicationId: i.medicationId,
		medicationName: i.medicationName,
		dosage: i.dosage,
		endsOn: i.endsOn,
		fromOtherDoctor: i.fromOtherDoctor,
		otherDoctorName: i.otherDoctorName,
		stoppedEncounterId: i.stoppedEncounterId,
		updatedAt: i.updatedAt.toISOString(),
		updatedBy: i.updatedBy
	};
}

type Context = {
	tx: Tx;
	doctorId: string;
	patientId: string;
	encounterId: string;
	encounterDay: string;
	timeline: Timeline;
	/** Day of each encounter, to name them in messages. */
	dayOf: Map<string, string>;
};

function laterChangeMessage(ctx: Context, name: string, encounterId: string) {
	const day = ctx.dayOf.get(encounterId);
	const when = day ? ` de ${day.split('-').reverse().join('/')}` : '';
	return `${name} já foi alterado na consulta${when}. Ajuste aquela consulta primeiro.`;
}

async function fetchItem(ctx: Context, id: string) {
	const [row] = await ctx.tx
		.select()
		.from(prescriptionItems)
		.where(and(eq(prescriptionItems.id, id), eq(prescriptionItems.doctorId, ctx.doctorId)));
	return row;
}

async function writeAudit(ctx: Context, itemId: string, action: 'create' | 'update' | 'delete', before?: PrescriptionItem) {
	await ctx.tx.insert(auditEvents).values({
		actorId: ctx.doctorId,
		entity: 'prescription_item',
		entityId: itemId,
		action,
		before: before ? snapshotItem(before) : null
	});
}

async function insertItem(ctx: Context, fields: ItemFields, replacesId: string | null) {
	const medication = await resolveMedication(ctx.tx, ctx.doctorId, fields.medicationName, fields.medicationId);
	const [item] = await ctx.tx
		.insert(prescriptionItems)
		.values({
			doctorId: ctx.doctorId,
			patientId: ctx.patientId,
			medicationId: medication.id,
			medicationName: medication.name,
			dosage: fields.dosage,
			endsOn: fields.endsOn,
			fromOtherDoctor: fields.fromOtherDoctor,
			otherDoctorName: fields.fromOtherDoctor ? fields.otherDoctorName : null,
			startedEncounterId: ctx.encounterId,
			replacesId,
			createdBy: ctx.doctorId,
			updatedBy: ctx.doctorId
		})
		.returning();
	await writeAudit(ctx, item.id, 'create');
}

/** Corrects an item in place (typos and the like). Returns whether anything changed. */
async function correctItem(ctx: Context, itemId: string, fields: ItemFields) {
	const current = await fetchItem(ctx, itemId);
	if (!current) return false;
	const medication = await resolveMedication(ctx.tx, ctx.doctorId, fields.medicationName, fields.medicationId);
	const next = {
		medicationId: medication.id,
		medicationName: medication.name,
		dosage: fields.dosage,
		endsOn: fields.endsOn,
		fromOtherDoctor: fields.fromOtherDoctor,
		otherDoctorName: fields.fromOtherDoctor ? fields.otherDoctorName : null
	};
	const same =
		current.medicationName === next.medicationName &&
		current.medicationId === next.medicationId &&
		current.dosage === next.dosage &&
		current.endsOn === next.endsOn &&
		current.fromOtherDoctor === next.fromOtherDoctor &&
		current.otherDoctorName === next.otherDoctorName;
	if (same) return false;
	await ctx.tx
		.update(prescriptionItems)
		.set({ ...next, updatedAt: new Date(), updatedBy: ctx.doctorId })
		.where(eq(prescriptionItems.id, itemId));
	await writeAudit(ctx, itemId, 'update', current);
	return true;
}

async function setStopped(ctx: Context, itemId: string, stoppedEncounterId: string | null) {
	const current = await fetchItem(ctx, itemId);
	if (!current || current.stoppedEncounterId === stoppedEncounterId) return;
	await ctx.tx
		.update(prescriptionItems)
		.set({ stoppedEncounterId, updatedAt: new Date(), updatedBy: ctx.doctorId })
		.where(eq(prescriptionItems.id, itemId));
	await writeAudit(ctx, itemId, 'update', current);
}

/** Removes an item started at this encounter. Refused if a later encounter already changed it. */
async function removeItem(ctx: Context, item: TimelineItem) {
	if (item.stoppedEncounterId && item.stoppedEncounterId !== ctx.encounterId) {
		throw new PrescriptionError(laterChangeMessage(ctx, item.medicationName, item.stoppedEncounterId));
	}
	const current = await fetchItem(ctx, item.id);
	if (!current) return;
	await ctx.tx
		.update(prescriptionItems)
		.set({ deletedAt: new Date(), deletedBy: ctx.doctorId })
		.where(eq(prescriptionItems.id, item.id));
	await writeAudit(ctx, item.id, 'delete', current);
}

/**
 * Applies what an encounter does to the patient's prescription, inside the caller's transaction.
 * Throws PrescriptionError (rolling the transaction back) when a change conflicts with a later
 * encounter or the form is out of date. Returns whether anything changed.
 */
export async function applyPrescription(
	tx: Tx,
	doctorId: string,
	patientId: string,
	encounter: { id: string; occurredOn: string },
	input: PrescriptionInput
): Promise<boolean> {
	// One prescription change at a time per patient
	await tx
		.select({ id: patients.id })
		.from(patients)
		.where(and(eq(patients.id, patientId), eq(patients.doctorId, doctorId)))
		.for('update');
	const timeline = await loadTimeline(tx, doctorId, patientId);
	const ctx: Context = {
		tx,
		doctorId,
		patientId,
		encounterId: encounter.id,
		encounterDay: encounter.occurredOn,
		timeline,
		dayOf: new Map(timeline.encounters.map((e) => [e.id, e.occurredOn]))
	};
	const before = new Map(prescriptionBefore(timeline, encounter.id).map((i) => [i.id, i]));
	const startedHere = timeline.items.filter((i) => i.startedEncounterId === encounter.id);
	const replacementOf = new Map(startedHere.filter((i) => i.replacesId).map((i) => [i.replacesId!, i]));
	const addedHere = new Map(startedHere.filter((i) => !i.replacesId).map((i) => [i.id, i]));
	let changed = false;

	for (const row of input.current) {
		const item = before.get(row.itemId);
		if (!item) {
			throw new PrescriptionError(
				'A prescrição desta data é diferente da mostrada na página. Recarregue e confira. ' +
					'Para mudar a prescrição numa consulta com data anterior à última, salve a consulta e depois edite a prescrição nela.'
			);
		}
		const stoppedHere = item.stoppedEncounterId === encounter.id;
		const stoppedLater = item.stoppedEncounterId !== null && !stoppedHere;
		const replacement = replacementOf.get(item.id);

		if (row.action === 'keep') {
			if (replacement) {
				await removeItem(ctx, replacement);
				changed = true;
			}
			if (stoppedHere) {
				await setStopped(ctx, item.id, null);
				changed = true;
			}
			continue;
		}
		if (stoppedLater) {
			throw new PrescriptionError(laterChangeMessage(ctx, item.medicationName, item.stoppedEncounterId!));
		}
		if (row.action === 'stop') {
			if (replacement) {
				await removeItem(ctx, replacement);
				changed = true;
			}
			if (!stoppedHere) {
				await setStopped(ctx, item.id, encounter.id);
				changed = true;
			}
			continue;
		}
		// change: stop the item here and start its replacement
		if (!row.replacement) throw new PrescriptionError(`Informe a nova dose de ${item.medicationName}.`);
		if (!stoppedHere) {
			await setStopped(ctx, item.id, encounter.id);
			changed = true;
		}
		if (replacement) {
			if (await correctItem(ctx, replacement.id, row.replacement)) changed = true;
		} else {
			await insertItem(ctx, row.replacement, item.id);
			changed = true;
		}
	}

	for (const row of input.added) {
		if (row.itemId) {
			const item = addedHere.get(row.itemId);
			if (!item) {
				throw new PrescriptionError('A prescrição mudou depois que você abriu esta página. Recarregue e confira.');
			}
			if (row.remove) {
				await removeItem(ctx, item);
				changed = true;
			} else if (await correctItem(ctx, item.id, row.fields)) {
				changed = true;
			}
		} else if (!row.remove) {
			await insertItem(ctx, row.fields, null);
			changed = true;
		}
	}
	return changed;
}

/**
 * Refuses an encounter date change that would put a medication's stop before its start. Call it
 * inside the transaction, after the new date is saved.
 */
export async function checkPrescriptionOrder(tx: Tx, doctorId: string, patientId: string) {
	const timeline = await loadTimeline(tx, doctorId, patientId);
	const wrong = itemsOutOfOrder(timeline);
	if (wrong.length > 0) {
		const names = wrong.map((i) => i.medicationName).join(', ');
		throw new PrescriptionError(
			`Com essa data, ${names} seria suspenso antes de ter começado. Confira a data ou ajuste as consultas.`
		);
	}
}

/**
 * Before an encounter is deleted: what it changed in the prescription, and the later encounters
 * that build on those changes (the deletion is refused while there are any).
 */
export async function prescriptionDeletionImpact(db: Tx, doctorId: string, patientId: string, encounterId: string) {
	const timeline = await loadTimeline(db, doctorId, patientId);
	const changes: EncounterChanges = changesAt(timeline, encounterId);
	const dayOf = new Map(timeline.encounters.map((e) => [e.id, e.occurredOn]));
	const blockers = timeline.items
		.filter((i) => i.startedEncounterId === encounterId && i.stoppedEncounterId && i.stoppedEncounterId !== encounterId)
		.map((i) => ({ medicationName: i.medicationName, occurredOn: dayOf.get(i.stoppedEncounterId!) ?? '' }));
	return { changes, blockers };
}

/**
 * Undoes an encounter's prescription changes as part of deleting it: medications it started are
 * soft-deleted and medications it stopped are taken again. Assumes there are no blockers.
 */
export async function undoPrescriptionOf(tx: Tx, doctorId: string, patientId: string, encounterId: string) {
	const ctxBase = { tx, doctorId, patientId, encounterId, encounterDay: '', timeline: { encounters: [], items: [] }, dayOf: new Map() };
	const ctx = ctxBase as Context;
	const started = await tx
		.select()
		.from(prescriptionItems)
		.where(
			and(
				eq(prescriptionItems.doctorId, doctorId),
				eq(prescriptionItems.startedEncounterId, encounterId),
				isNull(prescriptionItems.deletedAt)
			)
		);
	const now = new Date();
	if (started.length) {
		await tx
			.update(prescriptionItems)
			.set({ deletedAt: now, deletedBy: doctorId })
			.where(inArray(prescriptionItems.id, started.map((i) => i.id)));
		for (const item of started) await writeAudit(ctx, item.id, 'delete', item);
	}
	const stopped = await tx
		.select()
		.from(prescriptionItems)
		.where(
			and(
				eq(prescriptionItems.doctorId, doctorId),
				eq(prescriptionItems.stoppedEncounterId, encounterId),
				isNull(prescriptionItems.deletedAt)
			)
		);
	for (const item of stopped) {
		await tx
			.update(prescriptionItems)
			.set({ stoppedEncounterId: null, updatedAt: now, updatedBy: doctorId })
			.where(eq(prescriptionItems.id, item.id));
		await writeAudit(ctx, item.id, 'update', item);
	}
}

/** What the encounter form needs to show the prescription section. */
export function prescriptionFormData(timeline: Timeline, encounterId: string | null, today: string) {
	const { current, added } = encounterPrescription(timeline, encounterId, today);
	const items = current.map(({ item }) => ({
		id: item.id,
		medicationName: item.medicationName,
		dosage: item.dosage,
		endsOn: item.endsOn,
		fromOtherDoctor: item.fromOtherDoctor,
		otherDoctorName: item.otherDoctorName
	}));
	const values: PrescriptionFormValues = {
		current: Object.fromEntries(
			current.map(({ item, action, replacement }) => [
				item.id,
				{
					action,
					name: replacement?.medicationName ?? '',
					medicationId: replacement?.medicationId ?? '',
					dosage: replacement?.dosage ?? '',
					endsOn: replacement?.endsOn ?? ''
				}
			])
		),
		added: added.map((i) => ({
			id: i.id,
			name: i.medicationName,
			medicationId: i.medicationId ?? '',
			dosage: i.dosage ?? '',
			endsOn: i.endsOn ?? '',
			fromOther: i.fromOtherDoctor,
			otherDoctorName: i.otherDoctorName ?? '',
			remove: false
		}))
	};
	return { items, values };
}
