// Checks the tables read from an import file and turns them into the records to create. Pure: no
// database here (the checks that need the doctor's existing records are in dataImport.ts), so
// the unit tests call it directly.
//
// Rules agreed with Alex (2026-12-23): every row of the file comes in, or nothing does. An error
// (something FeFa cannot store as it is, like a patient without a name or an impossible date)
// stops the whole import until the file is fixed. A warning (like a CPF that repeats) never
// stops it: a patient is never skipped, a repeated CPF is marked as a possible duplicate.
import { digitsOnly, formatDate, isIsoDate, isValidCpf } from '#lib/format.ts';
import {
	ENCOUNTER_COLUMNS,
	headerKey,
	MEDICATION_COLUMNS,
	PATIENT_COLUMNS,
	SHEETS,
	type ColumnSpec
} from '#lib/dataImport.ts';
import type { Cell, Table, Tables } from './read';

export type Issue = { source: string; line: number | null; message: string };

export type PlannedPatient = {
	source: string;
	line: number;
	code: string;
	name: string;
	birthDate: string | null;
	cpf: string | null;
	phones: string[];
	address: string | null;
	note: string | null;
};

export type PlannedEncounter = { source: string; line: number; patientCode: string; occurredOn: string; note: string };

export type PlannedItem = {
	source: string;
	line: number;
	patientCode: string;
	name: string;
	dosage: string | null;
	startedOn: string;
	stoppedOn: string | null;
	otherDoctorName: string | null;
};

export type ImportPlan = {
	patients: PlannedPatient[];
	encounters: PlannedEncounter[];
	items: PlannedItem[];
	errors: Issue[];
	warnings: Issue[];
	/** Every patient code in the file, rows with errors included (references to them are not reported again). */
	codes: Set<string>;
};

// Same limits as the forms (src/lib/server/forms.ts)
const MAX = { code: 100, name: 200, address: 500, note: 20000, encounter: 100000, medication: 300, dosage: 2000, otherDoctor: 200 };

// ---------------------------------------------------------------------------------------------
// Cells

/** Text as it would show in the spreadsheet. Whole numbers lose Excel's ".0". */
export function cellText(cell: Cell): string {
	if (cell === null || cell === undefined) return '';
	if (cell instanceof Date) return formatDate(dateFromCell(cell) ?? '');
	if (typeof cell === 'number') return Number.isInteger(cell) ? String(cell) : String(cell).replace('.', ',');
	if (typeof cell === 'boolean') return cell ? 'Sim' : 'Não';
	return cell.replace(/\r\n?/g, '\n').trim();
}

const pad = (n: number) => String(n).padStart(2, '0');

function isoFromParts(y: number, m: number, d: number): string | null {
	const iso = `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
	return isIsoDate(iso) ? iso : null;
}

/** Excel stores dates as days since 1899-12-30 (counting its 1900 leap-year quirk). */
function fromExcelSerial(serial: number): string | null {
	if (!Number.isInteger(serial) || serial < 1 || serial > 2958465) return null;
	const date = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
	return isoFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/**
 * A calendar day from a cell: an Excel date, a date serial number, or text written dd/mm/aaaa
 * (also with - or .), d/m/aaaa, or aaaa-mm-dd. A two-digit year is refused: 01/02/45 could be
 * 1945 or 2045. Null when the cell holds no valid date.
 */
export function dateFromCell(cell: Cell): string | null {
	if (cell instanceof Date) {
		if (Number.isNaN(cell.getTime())) return null;
		// The library gives the day at 00:00 UTC
		return isoFromParts(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate());
	}
	if (typeof cell === 'number') return fromExcelSerial(cell);
	if (typeof cell !== 'string') return null;
	const text = cell.trim();
	let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
	if (m) return isoFromParts(Number(m[3]), Number(m[2]), Number(m[1]));
	m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(text);
	if (m) return isoFromParts(Number(m[1]), Number(m[2]), Number(m[3]));
	return null;
}

/** A CPF typed as a number loses its leading zeros in Excel: they are put back. */
function cpfFromCell(cell: Cell): string {
	if (typeof cell === 'number' && Number.isInteger(cell)) return String(cell).padStart(11, '0');
	return digitsOnly(cellText(cell));
}

// ---------------------------------------------------------------------------------------------
// Columns

type Columns<K extends string> = Record<K, number | null>;

/** Finds each column of the spec in the header. Missing required columns are errors. */
function mapColumns<K extends string>(table: Table, spec: Record<K, ColumnSpec>, errors: Issue[], warnings: Issue[]): Columns<K> | null {
	const byKey = new Map<string, K>();
	for (const [key, col] of Object.entries(spec) as [K, ColumnSpec][]) {
		for (const t of [col.title, ...(col.aliases ?? [])]) byKey.set(headerKey(t), key);
	}
	const found = Object.fromEntries(Object.keys(spec).map((k) => [k, null])) as Columns<K>;
	let ok = true;
	table.header.forEach((title, index) => {
		if (!title) return;
		const key = byKey.get(headerKey(title));
		if (!key) {
			warnings.push({ source: table.source, line: 1, message: `A coluna “${title}” não faz parte do modelo e será ignorada.` });
			return;
		}
		if (found[key] !== null) {
			errors.push({ source: table.source, line: 1, message: `A coluna “${spec[key].title}” aparece mais de uma vez.` });
			ok = false;
			return;
		}
		found[key] = index;
	});
	for (const [key, col] of Object.entries(spec) as [K, ColumnSpec][]) {
		if (col.required && found[key] === null) {
			errors.push({ source: table.source, line: 1, message: `Falta a coluna “${col.title}”, que é obrigatória.` });
			ok = false;
		}
	}
	return ok ? found : null;
}

const cellAt = <K extends string>(cells: Cell[], columns: Columns<K>, key: K): Cell => {
	const index = columns[key];
	return index === null ? null : (cells[index] ?? null);
};

// ---------------------------------------------------------------------------------------------

/** Checks every table. `today` is today in Brazil (YYYY-MM-DD): no date may be after it. */
export function checkTables(tables: Tables, today: string): ImportPlan {
	const plan: ImportPlan = { patients: [], encounters: [], items: [], errors: [], warnings: [], codes: new Set() };
	const { errors, warnings } = plan;
	const error = (table: Table, line: number, message: string) => errors.push({ source: table.source, line, message });

	// Patients
	const patientLines = new Map<string, { line: number }>();
	const cpfLines = new Map<string, PlannedPatient>();
	let withoutAddress = 0;
	if (tables.patients) {
		const table = tables.patients;
		const cols = mapColumns(table, PATIENT_COLUMNS, errors, warnings);
		if (cols) {
			for (const { line, cells } of table.rows) {
				const before = errors.length;
				const code = cellText(cellAt(cells, cols, 'code'));
				const name = cellText(cellAt(cells, cols, 'name')).replace(/\s+/g, ' ');
				const birthCell = cellAt(cells, cols, 'birthDate');
				const birthDate = cellText(birthCell) ? dateFromCell(birthCell) : null;
				const cpfCell = cellAt(cells, cols, 'cpf');
				const cpf = cellText(cpfCell) ? cpfFromCell(cpfCell) : null;
				const phones = cellText(cellAt(cells, cols, 'phones'))
					.split(/[;/\n|]+/)
					.map((p) => p.trim())
					.filter(Boolean);
				const address = cellText(cellAt(cells, cols, 'address')) || null;
				const note = cellText(cellAt(cells, cols, 'note')) || null;

				if (!code) error(table, line, 'Falta o código do paciente.');
				else if (code.length > MAX.code) error(table, line, `O código pode ter no máximo ${MAX.code} caracteres.`);
				else if (patientLines.has(code)) {
					error(table, line, `O código ${code} já aparece na linha ${patientLines.get(code)!.line}. Cada paciente precisa de um código só dele.`);
				}
				if (!name) error(table, line, 'Falta o nome do paciente.');
				else if (name.length > MAX.name) error(table, line, `O nome pode ter no máximo ${MAX.name} caracteres.`);
				if (cellText(birthCell) && !birthDate) error(table, line, `Data de nascimento inválida: “${cellText(birthCell)}”. Use dd/mm/aaaa.`);
				else if (birthDate && (birthDate > today || birthDate < '1900-01-01')) error(table, line, `Data de nascimento fora do esperado: ${formatDate(birthDate)}.`);
				if (cpf && !isValidCpf(cpf)) error(table, line, `CPF inválido: “${cellText(cpfCell)}”. Confira os 11 dígitos ou deixe em branco.`);
				if (phones.length > 10) error(table, line, 'No máximo 10 telefones por paciente.');
				for (const p of phones) {
					const d = digitsOnly(p).length;
					if (d < 8 || d > 15) error(table, line, `Telefone inválido: “${p}”. Use DDD e número.`);
				}
				if (address && address.length > MAX.address) error(table, line, `O endereço pode ter no máximo ${MAX.address} caracteres.`);
				if (note && note.length > MAX.note) error(table, line, `As observações podem ter no máximo ${MAX.note} caracteres.`);

				if (code && !patientLines.has(code)) patientLines.set(code, { line });
				if (code) plan.codes.add(code);
				if (errors.length > before) continue;

				const patient: PlannedPatient = { source: table.source, line, code, name, birthDate, cpf, phones, address, note };
				if (cpf) {
					const first = cpfLines.get(cpf);
					if (first) {
						warnings.push({
							source: table.source,
							line,
							message: `CPF igual ao de ${first.name} (linha ${first.line}). Os dois pacientes entram, marcados como possível duplicado.`
						});
					} else cpfLines.set(cpf, patient);
				}
				if (!address) withoutAddress++;
				plan.patients.push(patient);
			}
		}
	}

	// Encounters
	if (tables.encounters) {
		const table = tables.encounters;
		const cols = mapColumns(table, ENCOUNTER_COLUMNS, errors, warnings);
		if (cols) {
			for (const { line, cells } of table.rows) {
				const before = errors.length;
				const patientCode = cellText(cellAt(cells, cols, 'patientCode'));
				const dateCell = cellAt(cells, cols, 'date');
				const occurredOn = dateFromCell(dateCell);
				const note = cellText(cellAt(cells, cols, 'text'));
				if (!patientCode) error(table, line, 'Falta o código do paciente.');
				if (!cellText(dateCell)) error(table, line, 'Falta a data da consulta.');
				else if (!occurredOn) error(table, line, `Data inválida: “${cellText(dateCell)}”. Use dd/mm/aaaa.`);
				else if (occurredOn > today) error(table, line, `A data da consulta não pode ser no futuro: ${formatDate(occurredOn)}.`);
				else if (occurredOn < '1900-01-01') error(table, line, `Data da consulta fora do esperado: ${formatDate(occurredOn)}.`);
				if (!note) error(table, line, 'Falta o texto da consulta.');
				else if (note.length > MAX.encounter) error(table, line, 'O texto da consulta é longo demais.');
				if (errors.length > before) continue;
				plan.encounters.push({ source: table.source, line, patientCode, occurredOn: occurredOn!, note });
			}
		}
	}

	// Medications
	if (tables.medications) {
		const table = tables.medications;
		const cols = mapColumns(table, MEDICATION_COLUMNS, errors, warnings);
		if (cols) {
			for (const { line, cells } of table.rows) {
				const before = errors.length;
				const patientCode = cellText(cellAt(cells, cols, 'patientCode'));
				const name = cellText(cellAt(cells, cols, 'name')).replace(/\s+/g, ' ');
				const dosage = cellText(cellAt(cells, cols, 'dosage')) || null;
				const startCell = cellAt(cells, cols, 'startedOn');
				const startedOn = dateFromCell(startCell);
				const stopCell = cellAt(cells, cols, 'stoppedOn');
				const stoppedOn = cellText(stopCell) ? dateFromCell(stopCell) : null;
				const otherDoctorName = cellText(cellAt(cells, cols, 'otherDoctor')).replace(/\s+/g, ' ') || null;
				if (!patientCode) error(table, line, 'Falta o código do paciente.');
				if (!name) error(table, line, 'Falta o nome do medicamento.');
				else if (name.length > MAX.medication) error(table, line, `O nome do medicamento pode ter no máximo ${MAX.medication} caracteres.`);
				if (dosage && dosage.length > MAX.dosage) error(table, line, `A posologia pode ter no máximo ${MAX.dosage} caracteres.`);
				if (otherDoctorName && otherDoctorName.length > MAX.otherDoctor) error(table, line, `O nome do outro médico pode ter no máximo ${MAX.otherDoctor} caracteres.`);
				if (!cellText(startCell)) error(table, line, 'Falta a data de início.');
				else if (!startedOn) error(table, line, `Data de início inválida: “${cellText(startCell)}”. Use dd/mm/aaaa.`);
				else if (startedOn > today) error(table, line, `A data de início não pode ser no futuro: ${formatDate(startedOn)}.`);
				else if (startedOn < '1900-01-01') error(table, line, `Data de início fora do esperado: ${formatDate(startedOn)}.`);
				if (cellText(stopCell) && !stoppedOn) error(table, line, `Data de suspensão inválida: “${cellText(stopCell)}”. Use dd/mm/aaaa.`);
				else if (stoppedOn && stoppedOn > today) error(table, line, `A data de suspensão não pode ser no futuro: ${formatDate(stoppedOn)}.`);
				else if (stoppedOn && startedOn && stoppedOn <= startedOn) {
					error(table, line, `A suspensão (${formatDate(stoppedOn)}) precisa ser depois do início (${formatDate(startedOn)}).`);
				}
				if (errors.length > before) continue;
				plan.items.push({ source: table.source, line, patientCode, name, dosage, startedOn: startedOn!, stoppedOn, otherDoctorName });
			}
		}
	}

	if (withoutAddress > 0) {
		warnings.push({
			source: SHEETS[0].title,
			line: null,
			message: `${withoutAddress} ${withoutAddress === 1 ? 'paciente está' : 'pacientes estão'} sem endereço. O endereço é necessário para imprimir receita e pode ser preenchido depois.`
		});
	}
	return plan;
}
