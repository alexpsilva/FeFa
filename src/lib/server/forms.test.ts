import { describe, expect, it } from 'vitest';
import { parseProfileForm } from './forms';

const form = (values: Record<string, string>) => {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
};

describe('"Meus dados" form', () => {
	it('keeps only the digits of the CRM and the phone, and trims the address', () => {
		expect(parseProfileForm(form({ crmNumber: ' 52.123-4 ', crmUf: 'RJ', officeAddress: '  Rua Fictícia, 10  ', phone: '(21) 3456-7890' }))).toEqual({
			ok: true,
			data: { crmNumber: '521234', crmUf: 'RJ', officeAddress: 'Rua Fictícia, 10', phone: '2134567890' }
		});
	});

	it('requires the CRM, its state and the office address; the phone is optional', () => {
		expect(parseProfileForm(form({ crmNumber: '123', crmUf: 'SP', officeAddress: 'Rua Fictícia', phone: '' }))).toMatchObject({
			ok: true,
			data: { phone: null }
		});
		const result = parseProfileForm(form({ crmNumber: '', crmUf: '', officeAddress: '   ', phone: '' }));
		expect(result).toEqual({
			ok: false,
			errors: {
				crmNumber: 'Informe o número do CRM.',
				crmUf: 'Escolha o estado do CRM.',
				officeAddress: 'Informe o endereço do consultório.'
			}
		});
	});

	it('refuses letters in the CRM, an unknown state and a short phone', () => {
		const result = parseProfileForm(form({ crmNumber: 'CRM123', crmUf: 'XX', officeAddress: 'Rua', phone: '1234' }));
		expect(result.ok).toBe(false);
		if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(['crmNumber', 'crmUf', 'phone']);
	});
});
