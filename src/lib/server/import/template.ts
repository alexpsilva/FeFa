// The Excel template an admin downloads, fills in and imports: one sheet per kind of record,
// column titles from #lib/dataImport.ts, and two fictional example rows in each sheet to show
// the format (to be deleted before importing).
import writeXlsxFile from 'write-excel-file/node';
import { SHEETS } from '#lib/dataImport.ts';

type Cell = { value: string | Date | null; type?: typeof String | typeof Date; format?: string; fontWeight?: 'bold'; wrap?: boolean };

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

// Fictional people only (see AGENTS.md). CPFs are valid test numbers that belong to nobody known.
const EXAMPLES: Record<string, (string | Date | null)[][]> = {
	patients: [
		['1001', 'Maria Exemplo da Silva', day('1975-03-14'), '529.982.247-25', '(21) 98765-4321; (21) 2222-3333', 'Rua Fictícia, 100, apto 201 - Botafogo, Rio de Janeiro - RJ', 'Alérgica a dipirona'],
		['1002', 'João Exemplo Souza', day('1988-11-02'), '', '(21) 99876-5432', '', '']
	],
	encounters: [
		['1001', day('2024-02-10'), 'Primeira consulta. Pressão 150/95. Inicia losartana.'],
		['1001', day('2024-05-18'), 'Retorno. Pressão controlada.']
	],
	medications: [
		['1001', 'Losartana potássica 50 mg, comprimido', '1 comprimido pela manhã', day('2024-02-10'), null, ''],
		['1002', 'Levotiroxina sódica 50 mcg, comprimido', '1 comprimido em jejum', day('2023-08-01'), null, 'Dra. Fictícia Endocrino']
	]
};

export async function buildImportTemplate(): Promise<Buffer> {
	const sheets = SHEETS.map((sheet) => {
		const columns = Object.values(sheet.columns);
		const header: Cell[] = columns.map((c) => ({ value: c.title, fontWeight: 'bold' }));
		const rows: Cell[][] = EXAMPLES[sheet.key].map((row) =>
			row.map((value) =>
				value instanceof Date
					? { value, type: Date, format: 'dd/mm/yyyy' }
					: // Codes, CPFs and phones as text, so Excel keeps leading zeros
						{ value: value ?? null, type: String, wrap: true }
			)
		);
		return { sheet: sheet.title, data: [header, ...rows], columns: columns.map((c) => ({ width: Math.max(14, c.title.length + 4) })) };
	});
	return (await writeXlsxFile(sheets as never).toBuffer()) as Buffer;
}
