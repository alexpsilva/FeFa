// Rules for reading a patient's prescription out of its items. Pure functions, used by the server
// and covered by unit tests.
//
// An item is taken from the encounter that started it until the encounter that stopped it (or,
// for a time-limited treatment, until its planned last day). Encounters are ordered by their date
// and then by when they were recorded, so two encounters on the same day keep a stable order.

import { formatDate } from '#lib/format.ts';

export type TimelineEncounter = { id: string; occurredOn: string; createdAt: Date; kind?: string };

export type TimelineItem = {
	id: string;
	medicationId: string | null;
	medicationName: string;
	dosage: string | null;
	endsOn: string | null;
	fromOtherDoctor: boolean;
	otherDoctorName: string | null;
	startedEncounterId: string;
	stoppedEncounterId: string | null;
	replacesId: string | null;
};

export type Timeline = { encounters: TimelineEncounter[]; items: TimelineItem[] };

export type EncounterChanges = {
	/** Medications started at this encounter that do not replace another one. */
	started: TimelineItem[];
	/** Dose or medication changes: the item stopped here and the item that replaced it. */
	changed: { from: TimelineItem; to: TimelineItem }[];
	/** Medications stopped here and not replaced. */
	stopped: TimelineItem[];
};

function compareEncounters(a: TimelineEncounter, b: TimelineEncounter) {
	if (a.occurredOn !== b.occurredOn) return a.occurredOn < b.occurredOn ? -1 : 1;
	const byTime = a.createdAt.getTime() - b.createdAt.getTime();
	if (byTime !== 0) return byTime;
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Position of each encounter in the patient's history, oldest first. */
export function encounterPositions(encounters: TimelineEncounter[]): Map<string, number> {
	return new Map([...encounters].sort(compareEncounters).map((e, i) => [e.id, i]));
}

function stillPlanned(item: TimelineItem, day: string) {
	return item.endsOn === null || item.endsOn >= day;
}

/** The prescription right after an encounter: what the patient takes once the visit is over. */
export function prescriptionAfter(timeline: Timeline, encounterId: string): TimelineItem[] {
	const positions = encounterPositions(timeline.encounters);
	const at = positions.get(encounterId);
	const encounter = timeline.encounters.find((e) => e.id === encounterId);
	if (at === undefined || !encounter) return [];
	return sortItems(
		timeline.items.filter((item) => {
			const start = positions.get(item.startedEncounterId);
			if (start === undefined || start > at) return false;
			const stop = item.stoppedEncounterId === null ? undefined : positions.get(item.stoppedEncounterId);
			if (stop !== undefined && stop <= at) return false;
			return stillPlanned(item, encounter.occurredOn);
		})
	);
}

/**
 * The prescription the patient arrived with at an encounter: what that encounter can keep, change
 * or stop. Items this encounter itself stopped are included, since they were taken before it.
 */
export function prescriptionBefore(timeline: Timeline, encounterId: string): TimelineItem[] {
	const positions = encounterPositions(timeline.encounters);
	const at = positions.get(encounterId);
	const encounter = timeline.encounters.find((e) => e.id === encounterId);
	if (at === undefined || !encounter) return [];
	return sortItems(
		timeline.items.filter((item) => {
			const start = positions.get(item.startedEncounterId);
			if (start === undefined || start >= at) return false;
			if (item.stoppedEncounterId === encounterId) return true;
			const stop = item.stoppedEncounterId === null ? undefined : positions.get(item.stoppedEncounterId);
			if (stop !== undefined && stop < at) return false;
			return stillPlanned(item, encounter.occurredOn);
		})
	);
}

/** What the patient takes today: started, not stopped, and not past its planned last day. */
export function currentPrescription(timeline: Timeline, today: string): TimelineItem[] {
	return sortItems(timeline.items.filter((item) => item.stoppedEncounterId === null && stillPlanned(item, today)));
}

/** What an encounter changed in the prescription. */
export function changesAt(timeline: Timeline, encounterId: string): EncounterChanges {
	const startedHere = timeline.items.filter((i) => i.startedEncounterId === encounterId);
	const replaced = new Set(startedHere.map((i) => i.replacesId).filter((id): id is string => id !== null));
	const byId = new Map(timeline.items.map((i) => [i.id, i]));
	const changed: EncounterChanges['changed'] = [];
	const started: TimelineItem[] = [];
	for (const item of startedHere) {
		const from = item.replacesId ? byId.get(item.replacesId) : undefined;
		if (from && from.stoppedEncounterId === encounterId) changed.push({ from, to: item });
		else started.push(item);
	}
	const stopped = timeline.items.filter((i) => i.stoppedEncounterId === encounterId && !replaced.has(i.id));
	return { started: sortItems(started), changed, stopped: sortItems(stopped) };
}

export function hasChanges(changes: EncounterChanges) {
	return changes.started.length + changes.changed.length + changes.stopped.length > 0;
}

/**
 * Items whose start comes after their stop in the encounter order, which can happen when an
 * encounter's date is moved. The caller refuses such a change.
 */
export function itemsOutOfOrder(timeline: Timeline): TimelineItem[] {
	const positions = encounterPositions(timeline.encounters);
	return timeline.items.filter((item) => {
		if (item.stoppedEncounterId === null) return false;
		const start = positions.get(item.startedEncounterId);
		const stop = positions.get(item.stoppedEncounterId);
		return start !== undefined && stop !== undefined && stop <= start;
	});
}

function sortItems(items: TimelineItem[]) {
	return [...items].sort((a, b) => a.medicationName.localeCompare(b.medicationName, 'pt-BR'));
}

// ---------------------------------------------------------------------------------------------
// Encounter form

export type CurrentRow = {
	item: TimelineItem;
	action: 'keep' | 'change' | 'stop';
	/** The replacement started at this encounter, when the action is "change". */
	replacement: TimelineItem | null;
};

/**
 * The prescription section of an encounter, as saved: each medication the patient arrived with and
 * what this encounter did to it, and the medications this encounter added. With no encounter yet
 * (a new one), it starts from today's prescription with nothing changed.
 */
export function encounterPrescription(
	timeline: Timeline,
	encounterId: string | null,
	today: string
): { current: CurrentRow[]; added: TimelineItem[] } {
	if (!encounterId) {
		return {
			current: currentPrescription(timeline, today).map((item) => ({ item, action: 'keep', replacement: null })),
			added: []
		};
	}
	const startedHere = timeline.items.filter((i) => i.startedEncounterId === encounterId);
	const replacementOf = new Map(startedHere.filter((i) => i.replacesId).map((i) => [i.replacesId!, i]));
	const current = prescriptionBefore(timeline, encounterId).map((item): CurrentRow => {
		if (item.stoppedEncounterId !== encounterId) return { item, action: 'keep', replacement: null };
		const replacement = replacementOf.get(item.id) ?? null;
		return { item, action: replacement ? 'change' : 'stop', replacement };
	});
	return { current, added: sortItems(startedHere.filter((i) => !i.replacesId)) };
}

type ChangeSide = Pick<TimelineItem, 'medicationName' | 'dosage' | 'endsOn'>;

function regimen(item: ChangeSide): string {
	const dosage = item.dosage?.trim() ?? '';
	const until = item.endsOn ? `até ${formatDate(item.endsOn)}` : '';
	return [dosage, until].filter(Boolean).join(' ');
}

/**
 * One line for a dose or medication change in the consultation list, old → new (Alex,
 * 2026-12-21): "rivotril: 1x semana → 3x semana", or with another medication
 * "Dipirona (1x dia) → Paracetamol (2x dia)" ("Dipirona → Paracetamol" when the dosage stays).
 */
export function describeChange(from: ChangeSide, to: ChangeSide): string {
	const before = regimen(from);
	const after = regimen(to);
	if (from.medicationName === to.medicationName) {
		if (before === after) return `${to.medicationName}: alterado`;
		return `${to.medicationName}: ${before || 'sem posologia'} → ${after || 'sem posologia'}`;
	}
	// Another medication with the same dosage: the names say it all
	if (before === after) return `${from.medicationName} → ${to.medicationName}`;
	const side = (name: string, text: string) => (text ? `${name} (${text})` : name);
	return `${side(from.medicationName, before)} → ${side(to.medicationName, after)}`;
}
