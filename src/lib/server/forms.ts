import { z } from 'zod';
import { digitsOnly, isIsoDate, isValidCpf, todayInBrazil } from '#lib/format.ts';
import type { EncounterInput, PatientInput } from './records';

export type FieldErrors = Record<string, string>;

const optionalText = (max: number, label: string) =>
	z
		.string()
		.max(max, `${label} pode ter no máximo ${max} caracteres.`)
		.transform((v) => (v.trim() ? v : null));

const patientSchema = z.object({
	name: z
		.string()
		.trim()
		.min(1, 'Informe o nome do paciente.')
		.max(200, 'O nome pode ter no máximo 200 caracteres.'),
	birthDate: z
		.string()
		.trim()
		.refine((v) => !v || isIsoDate(v), 'Data de nascimento inválida.')
		.refine((v) => !v || v <= todayInBrazil(), 'A data de nascimento não pode ser no futuro.')
		.refine((v) => !v || v >= '1900-01-01', 'Data de nascimento inválida.')
		.transform((v) => v || null),
	cpf: z
		.string()
		.trim()
		.refine((v) => !v || isValidCpf(v), 'CPF inválido. Confira os 11 dígitos.')
		.transform((v) => (v ? digitsOnly(v) : null)),
	phones: z
		.array(
			z
				.string()
				.trim()
				.refine((v) => !v || (digitsOnly(v).length >= 8 && digitsOnly(v).length <= 15), {
					message: 'Telefone inválido. Use DDD e número, como (21) 98765-4321.'
				})
		)
		.max(10, 'Informe no máximo 10 telefones.')
		.transform((list) => list.filter(Boolean)),
	address: optionalText(500, 'O endereço'),
	note: optionalText(20000, 'A observação')
});

const encounterSchema = z.object({
	occurredOn: z
		.string()
		.trim()
		.refine(isIsoDate, 'Informe a data da consulta.')
		.refine((v) => !isIsoDate(v) || v <= todayInBrazil(), 'A data da consulta não pode ser no futuro.'),
	note: z
		.string()
		.refine((v) => v.trim().length > 0, 'Escreva o conteúdo da consulta.')
		.refine((v) => v.length <= 100000, 'O texto da consulta é longo demais.')
});

function str(form: FormData, key: string) {
	const value = form.get(key);
	return typeof value === 'string' ? value : '';
}

function toErrors(error: z.ZodError): FieldErrors {
	const errors: FieldErrors = {};
	for (const issue of error.issues) {
		const key = issue.path[0] === 'phones' ? 'phones' : String(issue.path[0]);
		errors[key] ??= issue.message;
	}
	return errors;
}

/** The raw values, sent back to the form when saving fails so nothing typed is lost. */
export function patientFormValues(form: FormData) {
	return {
		name: str(form, 'name'),
		birthDate: str(form, 'birthDate'),
		cpf: str(form, 'cpf'),
		phones: form.getAll('phones').filter((v): v is string => typeof v === 'string'),
		address: str(form, 'address'),
		note: str(form, 'note')
	};
}

export function parsePatientForm(form: FormData):
	| { ok: true; data: PatientInput }
	| { ok: false; errors: FieldErrors } {
	const result = patientSchema.safeParse(patientFormValues(form));
	return result.success ? { ok: true, data: result.data } : { ok: false, errors: toErrors(result.error) };
}

export function encounterFormValues(form: FormData) {
	return { occurredOn: str(form, 'occurredOn'), note: str(form, 'note') };
}

export function parseEncounterForm(form: FormData):
	| { ok: true; data: EncounterInput }
	| { ok: false; errors: FieldErrors } {
	const result = encounterSchema.safeParse(encounterFormValues(form));
	return result.success ? { ok: true, data: result.data } : { ok: false, errors: toErrors(result.error) };
}
