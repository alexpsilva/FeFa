import { describe, expect, it } from 'vitest';
import {
	ageOn,
	formatCpf,
	formatDate,
	formatDateTime,
	formatPhone,
	isIsoDate,
	isValidCpf,
	normalizeName,
	todayInBrazil
} from './format';

describe('normalizeName', () => {
	it('removes accents, case and extra spaces', () => {
		expect(normalizeName('  José   da SILVA ')).toBe('jose da silva');
		expect(normalizeName('Conceição')).toBe('conceicao');
	});
});

describe('CPF', () => {
	it('accepts valid check digits and rejects others', () => {
		expect(isValidCpf('529.982.247-25')).toBe(true);
		expect(isValidCpf('52998224726')).toBe(false);
		expect(isValidCpf('111.111.111-11')).toBe(false);
		expect(isValidCpf('123')).toBe(false);
	});
	it('formats 11 digits', () => {
		expect(formatCpf('52998224725')).toBe('529.982.247-25');
	});
});

describe('formatPhone', () => {
	it('formats mobile and landline numbers', () => {
		expect(formatPhone('21987654321')).toBe('(21) 98765-4321');
		expect(formatPhone('2133334444')).toBe('(21) 3333-4444');
		expect(formatPhone('+1 555 0100')).toBe('+1 555 0100');
	});
});

describe('dates', () => {
	it('validates calendar dates', () => {
		expect(isIsoDate('2024-02-29')).toBe(true);
		expect(isIsoDate('2023-02-29')).toBe(false);
		expect(isIsoDate('07/03/2024')).toBe(false);
	});
	it('formats a calendar date without shifting the day', () => {
		expect(formatDate('2024-03-07')).toBe('07/03/2024');
	});
	it('uses the Brazilian day near midnight UTC', () => {
		// 02:30 UTC on the 8th is still 23:30 on the 7th in São Paulo
		expect(todayInBrazil(new Date('2024-03-08T02:30:00Z'))).toBe('2024-03-07');
		expect(formatDateTime(new Date('2024-03-08T02:30:00Z'))).toBe('07/03/2024 às 23:30');
	});
	it('computes age around the birthday', () => {
		expect(ageOn('1990-06-15', '2024-06-14')).toBe(33);
		expect(ageOn('1990-06-15', '2024-06-15')).toBe(34);
		expect(ageOn('2030-01-01', '2024-06-15')).toBe(null);
	});
});
