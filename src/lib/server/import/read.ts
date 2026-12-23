// Reads the files of an import into plain tables, one per kind of record. Nothing here touches the
// database, so the unit tests call it directly. An Excel file (.xlsx) holds every kind in its own
// sheet; CSV files hold one kind each, told apart by their name or, failing that, their columns.
import readXlsxFile from 'read-excel-file/node';
import { headerKey, MAX_IMPORT_BYTES, SHEETS, type SheetKey, type SheetSpec } from '#lib/dataImport.ts';

export type Cell = string | number | boolean | Date | null;

/** One kind of record as read from the file: the column titles and the rows under them. */
export type Table = {
	/** Where it came from, as shown in messages: the sheet name or the CSV file name. */
	source: string;
	header: string[];
	/** Each row with its line number in the spreadsheet (the header is line 1). */
	rows: { line: number; cells: Cell[] }[];
};

export type Tables = Partial<Record<SheetKey, Table>>;

export type UploadedFile = { name: string; bytes: Uint8Array };

export class ImportFileError extends Error {}

const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const isOldExcel = (b: Uint8Array) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

function sheetForName(name: string): SheetSpec | undefined {
	const key = headerKey(name);
	return SHEETS.find((s) => [s.title, ...s.aliases].some((t) => headerKey(t) === key));
}

function sheetForFileName(fileName: string): SheetSpec | undefined {
	const base = headerKey(fileName.replace(/\.[^.]*$/, ''));
	// "pacientes.csv", "modelo - Pacientes.csv", "consultas_2020.csv"
	return SHEETS.find((s) => [s.title, ...s.aliases].some((t) => base.includes(headerKey(t))));
}

/** For a CSV with a name that says nothing: the kind whose required columns are all there. */
function sheetForHeader(header: string[]): SheetSpec | undefined {
	const keys = new Set(header.map(headerKey));
	const fits = (s: SheetSpec) =>
		Object.values(s.columns)
			.filter((c) => c.required)
			.every((c) => [c.title, ...(c.aliases ?? [])].some((t) => keys.has(headerKey(t))));
	// Most specific first: medications and encounters also have a patient code
	return [...SHEETS].reverse().find(fits);
}

const isBlank = (c: Cell) => c === null || c === undefined || (typeof c === 'string' && c.trim() === '');

function toTable(source: string, data: Cell[][]): Table | null {
	// Leading blank rows are skipped; the first row with anything in it is the header
	let start = 0;
	while (start < data.length && data[start].every(isBlank)) start++;
	if (start >= data.length) return null;
	const header = data[start].map((c) => (isBlank(c) ? '' : String(c).trim()));
	const rows: Table['rows'] = [];
	for (let i = start + 1; i < data.length; i++) {
		const cells = data[i].map((c) => (c === undefined ? null : c));
		if (cells.every(isBlank)) continue;
		rows.push({ line: i + 1, cells });
	}
	return { source, header, rows };
}

// ---------------------------------------------------------------------------------------------
// CSV

/** UTF-8 when the bytes are valid UTF-8 (the BOM is dropped), otherwise Windows-1252 (Excel's "CSV" on Windows). */
export function decodeText(bytes: Uint8Array): string {
	try {
		return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
	} catch {
		return new TextDecoder('windows-1252').decode(bytes);
	}
}

/** The separator used in the first line, outside quotes: semicolon (Brazilian Excel), comma or tab. */
function detectSeparator(text: string): string {
	const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
	let quoted = false;
	for (const ch of text) {
		if (ch === '"') quoted = !quoted;
		else if (!quoted && (ch === '\n' || ch === '\r')) break;
		else if (!quoted && ch in counts) counts[ch]++;
	}
	const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
	return n > 0 ? best : ';';
}

/** RFC 4180 CSV: quoted fields may hold separators, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
	const sep = detectSeparator(text);
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i++;
				} else quoted = false;
			} else field += ch;
		} else if (ch === '"' && field === '') quoted = true;
		else if (ch === sep) {
			row.push(field);
			field = '';
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else field += ch;
	}
	if (quoted) throw new ImportFileError('O arquivo CSV tem aspas que não foram fechadas.');
	if (field !== '' || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

// ---------------------------------------------------------------------------------------------

function addTable(tables: Tables, key: SheetKey, table: Table) {
	if (tables[key]) {
		const spec = SHEETS.find((s) => s.key === key)!;
		throw new ImportFileError(`Há mais de uma planilha de ${spec.title} (${tables[key]!.source} e ${table.source}). Junte as duas em uma só.`);
	}
	tables[key] = table;
}

async function readXlsx(file: UploadedFile, tables: Tables) {
	let sheets: { sheet: string; data: Cell[][] }[];
	try {
		sheets = (await readXlsxFile(Buffer.from(file.bytes))) as { sheet: string; data: Cell[][] }[];
	} catch {
		throw new ImportFileError(`Não foi possível ler ${file.name} como planilha do Excel. Salve de novo como .xlsx e tente outra vez.`);
	}
	let found = 0;
	for (const { sheet, data } of sheets) {
		const spec = sheetForName(sheet);
		if (!spec) continue;
		const table = toTable(sheet, data);
		if (table) {
			addTable(tables, spec.key, table);
			found++;
		}
	}
	if (found === 0) {
		throw new ImportFileError(
			`${file.name} não tem as abas do modelo (Pacientes, Consultas, Medicacoes). Baixe o modelo e use os mesmos nomes de aba.`
		);
	}
}

function readCsv(file: UploadedFile, tables: Tables) {
	const table = toTable(file.name, parseCsv(decodeText(file.bytes)));
	if (!table) return;
	const spec = sheetForFileName(file.name) ?? sheetForHeader(table.header);
	if (!spec) {
		throw new ImportFileError(
			`Não deu para saber se ${file.name} tem pacientes, consultas ou medicações. Dê ao arquivo um nome como pacientes.csv, consultas.csv ou medicacoes.csv.`
		);
	}
	addTable(tables, spec.key, table);
}

/** Reads every file of one import. Throws ImportFileError with a message for the admin. */
export async function readImportFiles(files: UploadedFile[]): Promise<Tables> {
	const real = files.filter((f) => f.bytes.length > 0);
	if (real.length === 0) throw new ImportFileError('Escolha o arquivo a importar.');
	const total = real.reduce((sum, f) => sum + f.bytes.length, 0);
	if (total > MAX_IMPORT_BYTES) {
		throw new ImportFileError('Os arquivos passam de 4 MB. Divida os pacientes em mais de um arquivo e importe um de cada vez.');
	}
	const tables: Tables = {};
	for (const file of real) {
		const lower = file.name.toLowerCase();
		if (isZip(file.bytes)) await readXlsx(file, tables);
		else if (isOldExcel(file.bytes) || lower.endsWith('.xls')) {
			throw new ImportFileError(`${file.name} está no formato antigo do Excel (.xls). Abra no Excel e salve como .xlsx.`);
		} else if (lower.endsWith('.csv') || lower.endsWith('.txt') || lower.endsWith('.tsv')) readCsv(file, tables);
		else throw new ImportFileError(`${file.name} não é .xlsx nem .csv.`);
	}
	if (!tables.patients && !tables.encounters && !tables.medications) {
		throw new ImportFileError('O arquivo está vazio.');
	}
	return tables;
}
