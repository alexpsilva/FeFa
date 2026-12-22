import { describe, expect, it } from 'vitest';
import {
	changesAt,
	describeChange,
	currentPrescription,
	encounterPrescription,
	itemsOutOfOrder,
	prescriptionAfter,
	prescriptionBefore,
	type Timeline,
	type TimelineItem
} from './prescription';

const enc = (id: string, occurredOn: string, minute = 0) => ({
	id,
	occurredOn,
	createdAt: new Date(`2026-12-01T10:${String(minute).padStart(2, '0')}:00Z`)
});

function item(id: string, name: string, started: string, extra: Partial<TimelineItem> = {}): TimelineItem {
	return {
		id,
		medicationId: null,
		medicationName: name,
		dosage: null,
		endsOn: null,
		fromOtherDoctor: false,
		otherDoctorName: null,
		startedEncounterId: started,
		stoppedEncounterId: null,
		replacesId: null,
		...extra
	};
}

// First visit: A and B (B from another doctor). Second visit: stop A and B, start C, and change
// D... Third visit: Losartana dose goes from 50 to 100 mg.
const timeline: Timeline = {
	encounters: [enc('e1', '2026-01-10'), enc('e2', '2026-03-05'), enc('e3', '2026-06-20')],
	items: [
		item('a', 'Medicamento A', 'e1', { stoppedEncounterId: 'e2' }),
		item('b', 'Medicamento B', 'e1', { stoppedEncounterId: 'e2', fromOtherDoctor: true }),
		item('c', 'Medicamento C', 'e2'),
		item('l50', 'Losartana 50 mg', 'e1', { stoppedEncounterId: 'e3' }),
		item('l100', 'Losartana 100 mg', 'e3', { replacesId: 'l50' }),
		item('atb', 'Amoxicilina 500 mg', 'e2', { endsOn: '2026-03-12' })
	]
};

const names = (items: TimelineItem[]) => items.map((i) => i.medicationName);

describe('prescription at a point in time', () => {
	it('gives what the patient takes after each encounter', () => {
		expect(names(prescriptionAfter(timeline, 'e1'))).toEqual(['Losartana 50 mg', 'Medicamento A', 'Medicamento B']);
		expect(names(prescriptionAfter(timeline, 'e2'))).toEqual(['Amoxicilina 500 mg', 'Losartana 50 mg', 'Medicamento C']);
		expect(names(prescriptionAfter(timeline, 'e3'))).toEqual(['Losartana 100 mg', 'Medicamento C']);
	});

	it('gives what the patient arrived with, including what the encounter stopped', () => {
		expect(names(prescriptionBefore(timeline, 'e1'))).toEqual([]);
		expect(names(prescriptionBefore(timeline, 'e2'))).toEqual(['Losartana 50 mg', 'Medicamento A', 'Medicamento B']);
		// The antibiotic ended on 12 March, before the third encounter
		expect(names(prescriptionBefore(timeline, 'e3'))).toEqual(['Losartana 50 mg', 'Medicamento C']);
	});

	it('leaves time-limited treatments out after their last day', () => {
		expect(names(currentPrescription(timeline, '2026-03-12'))).toContain('Amoxicilina 500 mg');
		expect(names(currentPrescription(timeline, '2026-03-13'))).not.toContain('Amoxicilina 500 mg');
		expect(names(currentPrescription(timeline, '2026-12-01'))).toEqual(['Losartana 100 mg', 'Medicamento C']);
	});

	it('orders encounters of the same day by when they were recorded', () => {
		const sameDay: Timeline = {
			encounters: [enc('late', '2026-02-01', 30), enc('early', '2026-02-01', 5)],
			items: [item('x', 'X', 'early', { stoppedEncounterId: 'late' })]
		};
		expect(names(prescriptionAfter(sameDay, 'early'))).toEqual(['X']);
		expect(names(prescriptionAfter(sameDay, 'late'))).toEqual([]);
	});
});

describe('what an encounter changed', () => {
	it('separates started, changed and stopped medications', () => {
		const second = changesAt(timeline, 'e2');
		expect(names(second.started)).toEqual(['Amoxicilina 500 mg', 'Medicamento C']);
		expect(names(second.stopped)).toEqual(['Medicamento A', 'Medicamento B']);
		expect(second.changed).toEqual([]);

		const third = changesAt(timeline, 'e3');
		expect(third.started).toEqual([]);
		expect(third.stopped).toEqual([]);
		expect(third.changed.map((c) => [c.from.medicationName, c.to.medicationName])).toEqual([
			['Losartana 50 mg', 'Losartana 100 mg']
		]);
	});

	it('describes the encounter form: kept, changed, stopped and added', () => {
		const form = encounterPrescription(timeline, 'e2', '2026-12-01');
		expect(form.current.map((r) => [r.item.medicationName, r.action])).toEqual([
			['Losartana 50 mg', 'keep'],
			['Medicamento A', 'stop'],
			['Medicamento B', 'stop']
		]);
		expect(names(form.added)).toEqual(['Amoxicilina 500 mg', 'Medicamento C']);

		const third = encounterPrescription(timeline, 'e3', '2026-12-01');
		const losartana = third.current.find((r) => r.item.id === 'l50')!;
		expect(losartana.action).toBe('change');
		expect(losartana.replacement?.medicationName).toBe('Losartana 100 mg');

		const fresh = encounterPrescription(timeline, null, '2026-12-01');
		expect(fresh.current.every((r) => r.action === 'keep')).toBe(true);
		expect(names(fresh.current.map((r) => r.item))).toEqual(['Losartana 100 mg', 'Medicamento C']);
	});
});

describe('encounter dates', () => {
	it('finds medications that would be stopped before they started', () => {
		expect(itemsOutOfOrder(timeline)).toEqual([]);
		const moved: Timeline = { ...timeline, encounters: [enc('e1', '2026-04-01'), enc('e2', '2026-03-05'), enc('e3', '2026-06-20')] };
		expect(names(itemsOutOfOrder(moved))).toEqual(['Medicamento A', 'Medicamento B']);
	});
});

describe('describeChange', () => {
	const item = (medicationName: string, dosage: string | null, endsOn: string | null = null) => ({ medicationName, dosage, endsOn });

	it('shows the old and the new dosage of the same medication', () => {
		expect(describeChange(item('rivotril', '1x semana'), item('rivotril', '3x semana'))).toBe('rivotril: 1x semana → 3x semana');
	});

	it('says when a side has no dosage', () => {
		expect(describeChange(item('rivotril', null), item('rivotril', '3x semana'))).toBe('rivotril: sem posologia → 3x semana');
		expect(describeChange(item('rivotril', '1x dia'), item('rivotril', '  '))).toBe('rivotril: 1x dia → sem posologia');
	});

	it('includes the planned last day when it changes', () => {
		expect(describeChange(item('suco verde', '1x por mês'), item('suco verde', '1x por mês', '2027-10-10'))).toBe(
			'suco verde: 1x por mês → 1x por mês até 10/10/2027'
		);
	});

	it('names both medications when one replaces the other', () => {
		expect(describeChange(item('Dipirona', '1x dia'), item('Paracetamol', '2x dia'))).toBe('Dipirona (1x dia) → Paracetamol (2x dia)');
		expect(describeChange(item('Dipirona', null), item('Paracetamol', '2x dia'))).toBe('Dipirona → Paracetamol (2x dia)');
		expect(describeChange(item('Losartana 50 mg', '1x dia'), item('Losartana 100 mg', '1x dia'))).toBe('Losartana 50 mg → Losartana 100 mg');
	});

	it('still says something when nothing it shows changed', () => {
		expect(describeChange(item('rivotril', '1x dia'), item('rivotril', '1x dia'))).toBe('rivotril: alterado');
	});
});
