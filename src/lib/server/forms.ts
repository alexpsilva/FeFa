import { z } from 'zod';
import { digitsOnly, isIsoDate, isValidCpf, todayInBrazil } from '#lib/format.ts';
import { MAX_CRM_DIGITS, MAX_OFFICE_ADDRESS, UFS, type DoctorProfile } from '#lib/doctorProfile.ts';
import type { EncounterInput, PatientInput } from './records';
import type { ItemFields, PrescriptionInput } from './prescriptions';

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

// ---------------------------------------------------------------------------------------------
// Prescription section of the encounter form
//
// Field names:
//   current.<itemId>.action          keep | change | stop, for each medication the patient arrived with
//   current.<itemId>.name, .medicationId, .dosage, .endsOn   the new dose when the action is "change"
//   added.<n>.id                     empty for a new row, the item id for a row saved earlier
//   added.<n>.name, .medicationId, .dosage, .endsOn, .fromOther, .otherDoctorName, .remove

export type PrescriptionRowValues = {
	name: string;
	medicationId: string;
	dosage: string;
	endsOn: string;
};

export type AddedRowValues = PrescriptionRowValues & {
	id: string;
	fromOther: boolean;
	otherDoctorName: string;
	remove: boolean;
};

export type PrescriptionFormValues = {
	current: Record<string, PrescriptionRowValues & { action: 'keep' | 'change' | 'stop' }>;
	added: AddedRowValues[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function prescriptionFormValues(form: FormData): PrescriptionFormValues {
	const current: PrescriptionFormValues['current'] = {};
	const addedIndexes = new Set<number>();
	for (const key of form.keys()) {
		const c = /^current\.([0-9a-f-]{36})\.action$/i.exec(key);
		if (c && UUID.test(c[1])) {
			const id = c[1];
			const action = str(form, key);
			current[id] = {
				action: action === 'change' || action === 'stop' ? action : 'keep',
				name: str(form, `current.${id}.name`),
				medicationId: str(form, `current.${id}.medicationId`),
				dosage: str(form, `current.${id}.dosage`),
				endsOn: str(form, `current.${id}.endsOn`)
			};
		}
		const a = /^added\.(\d{1,3})\./.exec(key);
		if (a) addedIndexes.add(Number(a[1]));
	}
	const added = [...addedIndexes]
		.sort((x, y) => x - y)
		.map((n) => ({
			id: str(form, `added.${n}.id`),
			name: str(form, `added.${n}.name`),
			medicationId: str(form, `added.${n}.medicationId`),
			dosage: str(form, `added.${n}.dosage`),
			endsOn: str(form, `added.${n}.endsOn`),
			fromOther: form.get(`added.${n}.fromOther`) !== null,
			otherDoctorName: str(form, `added.${n}.otherDoctorName`),
			remove: form.get(`added.${n}.remove`) !== null
		}));
	return { current, added };
}

function parseFields(
	row: PrescriptionRowValues & { fromOther?: boolean; otherDoctorName?: string },
	key: string,
	encounterDay: string,
	errors: FieldErrors
): ItemFields | null {
	const name = row.name.replace(/\s+/g, ' ').trim();
	const dosage = row.dosage.trim();
	const endsOn = row.endsOn.trim();
	const other = (row.otherDoctorName ?? '').trim();
	if (!name) errors[`${key}.name`] = 'Informe o medicamento.';
	else if (name.length > 300) errors[`${key}.name`] = 'O nome do medicamento pode ter no máximo 300 caracteres.';
	if (dosage.length > 2000) errors[`${key}.dosage`] = 'A posologia pode ter no máximo 2000 caracteres.';
	if (other.length > 200) errors[`${key}.otherDoctorName`] = 'O nome do médico pode ter no máximo 200 caracteres.';
	if (endsOn && !isIsoDate(endsOn)) errors[`${key}.endsOn`] = 'Data de término inválida.';
	else if (endsOn && isIsoDate(encounterDay) && endsOn < encounterDay) {
		errors[`${key}.endsOn`] = 'O término não pode ser antes da data da consulta.';
	}
	if (errors[`${key}.name`] || errors[`${key}.dosage`] || errors[`${key}.endsOn`] || errors[`${key}.otherDoctorName`]) {
		return null;
	}
	return {
		medicationName: name,
		medicationId: UUID.test(row.medicationId) ? row.medicationId : null,
		dosage: dosage || null,
		endsOn: endsOn || null,
		fromOtherDoctor: row.fromOther ?? false,
		otherDoctorName: other || null
	};
}

export function parsePrescriptionForm(
	values: PrescriptionFormValues,
	encounterDay: string
): { ok: true; data: PrescriptionInput; hasChanges: boolean } | { ok: false; errors: FieldErrors } {
	const errors: FieldErrors = {};
	const data: PrescriptionInput = { current: [], added: [] };
	for (const [itemId, row] of Object.entries(values.current)) {
		const replacement = row.action === 'change' ? parseFields(row, `current.${itemId}`, encounterDay, errors) : null;
		data.current.push({ itemId, action: row.action, replacement });
	}
	values.added.forEach((row, n) => {
		const id = UUID.test(row.id) ? row.id : null;
		const blank = !row.name.trim() && !row.dosage.trim() && !row.endsOn.trim() && !row.otherDoctorName.trim();
		if (!id && (row.remove || blank)) return;
		if (id && row.remove) {
			data.added.push({ itemId: id, remove: true, fields: emptyFields });
			return;
		}
		const fields = parseFields(row, `added.${n}`, encounterDay, errors);
		if (fields) data.added.push({ itemId: id, remove: false, fields });
	});
	if (Object.keys(errors).length) return { ok: false, errors };
	const hasChanges = data.current.some((r) => r.action !== 'keep') || data.added.some((r) => !r.remove);
	return { ok: true, data, hasChanges };
}

const emptyFields: ItemFields = {
	medicationName: '',
	medicationId: null,
	dosage: null,
	endsOn: null,
	fromOtherDoctor: false,
	otherDoctorName: null
};

/**
 * Parses the whole encounter form: date, note and prescription. The note may be empty when the
 * encounter changes the prescription.
 */
export function parseEncounterWithPrescription(form: FormData):
	| { ok: true; encounter: EncounterInput; prescription: PrescriptionInput }
	| { ok: false; errors: FieldErrors; prescriptionError?: string } {
	const values = encounterFormValues(form);
	const prescription = parsePrescriptionForm(prescriptionFormValues(form), values.occurredOn.trim());
	const errors: FieldErrors = prescription.ok ? {} : { ...prescription.errors };
	const dateResult = encounterSchema.shape.occurredOn.safeParse(values.occurredOn);
	if (!dateResult.success) errors.occurredOn = dateResult.error.issues[0].message;
	if (values.note.length > 100000) errors.note = 'O texto da consulta é longo demais.';
	else if (!values.note.trim() && !(prescription.ok && prescription.hasChanges)) {
		errors.note = 'Escreva o conteúdo da consulta ou altere a prescrição.';
	}
	if (Object.keys(errors).length || !prescription.ok) return { ok: false, errors };
	return {
		ok: true,
		encounter: { occurredOn: values.occurredOn.trim(), note: values.note.trim() ? values.note : '' },
		prescription: prescription.data
	};
}

/**
 * Parses the "Alterar prescrição" form: only the date and the prescription. Something in the
 * prescription has to change, since that is all the entry records.
 */
export function parsePrescriptionChangeForm(form: FormData):
	| { ok: true; encounter: EncounterInput; prescription: PrescriptionInput }
	| { ok: false; errors: FieldErrors; prescriptionError?: string } {
	const occurredOn = str(form, 'occurredOn').trim();
	const prescription = parsePrescriptionForm(prescriptionFormValues(form), occurredOn);
	const errors: FieldErrors = prescription.ok ? {} : { ...prescription.errors };
	const dateResult = encounterSchema.shape.occurredOn.safeParse(occurredOn);
	if (!dateResult.success) errors.occurredOn = dateResult.error.issues[0].message;
	if (!prescription.ok || Object.keys(errors).length) return { ok: false, errors };
	if (!prescription.hasChanges) {
		return {
			ok: false,
			errors,
			prescriptionError: 'Nada mudou na prescrição. Altere a dose, suspenda ou acrescente um remédio antes de salvar.'
		};
	}
	return {
		ok: true,
		encounter: { occurredOn, note: '', kind: 'prescription_change' },
		prescription: prescription.data
	};
}

// ---------------------------------------------------------------------------------------------
// User account form (Usuários screen)

const userSchema = z.object({
	name: z.string().trim().min(1, 'Informe o nome.').max(200, 'O nome pode ter no máximo 200 caracteres.'),
	email: z
		.string()
		.trim()
		.toLowerCase()
		.min(1, 'Informe o e-mail.')
		.max(320, 'E-mail longo demais.')
		.pipe(z.email('E-mail inválido.'))
});

export function userFormValues(form: FormData) {
	return { name: str(form, 'name'), email: str(form, 'email') };
}

export function parseUserForm(form: FormData):
	| { ok: true; data: { name: string; email: string } }
	| { ok: false; errors: FieldErrors } {
	const result = userSchema.safeParse(userFormValues(form));
	return result.success ? { ok: true, data: result.data } : { ok: false, errors: toErrors(result.error) };
}

export function parseTestDoctorForm(form: FormData): { ok: true; name: string } | { ok: false; errors: FieldErrors } {
	const result = userSchema.pick({ name: true }).safeParse({ name: str(form, 'name') });
	return result.success ? { ok: true, name: result.data.name } : { ok: false, errors: toErrors(result.error) };
}

// ---------------------------------------------------------------------------------------------
// "Meus dados": the doctor's professional data, printed on prescriptions

const profileSchema = z.object({
	crmNumber: z
		.string()
		.transform((v) => v.replace(/[\s.\-/]/g, ''))
		.pipe(
			z
				.string()
				.min(1, 'Informe o número do CRM.')
				.regex(/^[0-9]+$/, 'Use só os números do CRM.')
				.max(MAX_CRM_DIGITS, `O número do CRM pode ter no máximo ${MAX_CRM_DIGITS} dígitos.`)
		),
	crmUf: z.string().refine((v) => (UFS as readonly string[]).includes(v), 'Escolha o estado do CRM.'),
	officeAddress: z
		.string()
		.trim()
		.min(1, 'Informe o endereço do consultório.')
		.max(MAX_OFFICE_ADDRESS, `O endereço pode ter no máximo ${MAX_OFFICE_ADDRESS} caracteres.`),
	phone: z
		.string()
		.trim()
		.refine((v) => !v || (digitsOnly(v).length >= 8 && digitsOnly(v).length <= 15), 'Telefone inválido. Use DDD e número, como (21) 3456-7890.')
		.transform((v) => (v ? digitsOnly(v) : null))
});

export function profileFormValues(form: FormData) {
	return {
		crmNumber: str(form, 'crmNumber'),
		crmUf: str(form, 'crmUf'),
		officeAddress: str(form, 'officeAddress'),
		phone: str(form, 'phone')
	};
}

export function parseProfileForm(form: FormData): { ok: true; data: DoctorProfile } | { ok: false; errors: FieldErrors } {
	const result = profileSchema.safeParse(profileFormValues(form));
	return result.success ? { ok: true, data: result.data } : { ok: false, errors: toErrors(result.error) };
}
