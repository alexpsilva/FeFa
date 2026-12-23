// Reading and checking import files. Fictional data only.
import writeXlsxFile from 'write-excel-file/node';
import { describe, expect, it } from 'vitest';
import { isValidCpf } from '#lib/format.ts';
import { checkTables, dateFromCell } from './check';
import { decodeText, ImportFileError, parseCsv, readImportFiles } from './read';
import { buildImportTemplate } from './template';

const TODAY = '2026-12-23';
const text = (s: string) => new TextEncoder().encode(s);
const csv = (name: string, content: string) => ({ name, bytes: text(content) });

async function xlsx(sheets: { sheet: string; data: unknown[][] }[]) {
	const buffer = await writeXlsxFile(
		sheets.map((s) => ({
			sheet: s.sheet,
			data: s.data.map((row) => row.map((value) => (value instanceof Date ? { value, format: 'dd/mm/yyyy' } : { value })))
		})) as never
	).toBuffer();
	return { name: 'consultorio.xlsx', bytes: new Uint8Array(buffer as Buffer) };
}

describe('dates in import files', () => {
	it('reads Brazilian dates, ISO dates, Excel dates and Excel serial numbers', () => {
		expect(dateFromCell('07/03/2024')).toBe('2024-03-07');
		expect(dateFromCell('7/3/2024')).toBe('2024-03-07');
		expect(dateFromCell('07-03-2024')).toBe('2024-03-07');
		expect(dateFromCell('2024-03-07')).toBe('2024-03-07');
		expect(dateFromCell(new Date(Date.UTC(2024, 2, 7)))).toBe('2024-03-07');
		expect(dateFromCell(45358)).toBe('2024-03-07');
	});

	it('refuses impossible dates and two-digit years', () => {
		expect(dateFromCell('31/02/2024')).toBeNull();
		expect(dateFromCell('07/03/24')).toBeNull();
		expect(dateFromCell('março de 2024')).toBeNull();
		expect(dateFromCell(1.5)).toBeNull();
	});
});

describe('CSV files', () => {
	it('detects semicolons, quoted fields with line breaks, and Windows-1252 text', () => {
		expect(parseCsv('codigo;nome\n1;"Silva; Maria"\n2;"Linha 1\nLinha 2"\n')).toEqual([
			['codigo', 'nome'],
			['1', 'Silva; Maria'],
			['2', 'Linha 1\nLinha 2']
		]);
		expect(parseCsv('a,b\r\n"x ""y""",z')).toEqual([
			['a', 'b'],
			['x "y"', 'z']
		]);
		// "João" saved by Excel on Windows: ã is 0xE3
		expect(decodeText(new Uint8Array([0x4a, 0x6f, 0xe3, 0x6f]))).toBe('João');
		expect(decodeText(text('\uFEFFJoão'))).toBe('João');
	});

	it('tells the kind of each CSV by its name, or by its columns', async () => {
		const tables = await readImportFiles([
			csv('pacientes.csv', 'codigo;nome\n1;Ana Fictícia\n'),
			csv('export (2).csv', 'codigo_paciente;data;texto\n1;01/02/2024;Consulta\n')
		]);
		expect(tables.patients?.rows).toHaveLength(1);
		expect(tables.encounters?.rows[0]).toEqual({ line: 2, cells: ['1', '01/02/2024', 'Consulta'] });
	});

	it('explains files it cannot read', async () => {
		await expect(readImportFiles([csv('dados.xls', 'x')])).rejects.toThrow(/formato antigo/);
		await expect(readImportFiles([csv('notas.pdf', 'x')])).rejects.toThrow(ImportFileError);
		await expect(readImportFiles([csv('pacientes.csv', 'a;b\n1;2'), csv('pacientes2.csv', 'a;b\n1;2')])).rejects.toThrow(/mais de uma/);
	});
});

describe('Excel files', () => {
	it('reads each sheet of the template by its name', async () => {
		const file = await xlsx([
			{ sheet: 'Pacientes', data: [['Código', 'Nome', 'Data de nascimento'], ['1', 'Ana Fictícia', new Date(Date.UTC(1980, 4, 17))]] },
			{ sheet: 'Outra coisa', data: [['x']] }
		]);
		const tables = await readImportFiles([file]);
		expect(tables.patients?.header).toEqual(['Código', 'Nome', 'Data de nascimento']);
		const plan = checkTables(tables, TODAY);
		expect(plan.errors).toEqual([]);
		expect(plan.patients[0]).toMatchObject({ code: '1', name: 'Ana Fictícia', birthDate: '1980-05-17' });
	});

	it('the downloadable template reads back with no errors', async () => {
		const template = { name: 'modelo.xlsx', bytes: new Uint8Array(await buildImportTemplate()) };
		const plan = checkTables(await readImportFiles([template]), TODAY);
		expect(plan.errors).toEqual([]);
		expect(plan.patients.map((p) => p.code)).toEqual(['1001', '1002']);
		expect(plan.patients.every((p) => !p.cpf || isValidCpf(p.cpf))).toBe(true);
		expect(plan.encounters).toHaveLength(2);
		expect(plan.items.map((i) => i.otherDoctorName)).toEqual([null, 'Dra. Fictícia Endocrino']);
	});
});

describe('checking an import', () => {
	const tables = async (...files: { name: string; bytes: Uint8Array }[]) => checkTables(await readImportFiles(files), TODAY);

	it('keeps every patient with a repeated CPF, as a warning', async () => {
		const plan = await tables(csv('pacientes.csv', 'codigo;nome;cpf\n1;Ana Fictícia;529.982.247-25\n2;Ana F.;52998224725\n'));
		expect(plan.errors).toEqual([]);
		expect(plan.patients).toHaveLength(2);
		expect(plan.warnings.map((w) => w.message).join(' ')).toMatch(/CPF igual ao de Ana Fictícia \(linha 2\)/);
	});

	it('puts back the leading zeros of a CPF typed as a number in Excel', async () => {
		const file = await xlsx([{ sheet: 'Pacientes', data: [['codigo', 'nome', 'cpf'], [1, 'Bia Fictícia', 4815162395]] }]);
		const plan = checkTables(await readImportFiles([file]), TODAY);
		expect(plan.patients[0]).toMatchObject({ code: '1', cpf: '04815162395' });
	});

	it('reports errors with their line, and nothing with an error is planned', async () => {
		const plan = await tables(
			csv(
				'pacientes.csv',
				'codigo;nome;data_nascimento;cpf;telefones\n1;;01/01/1980;;\n1;Carla;31/02/1980;123;12\n2;Davi;;;"(21) 99999-0000; (21) 2222-3333"\n'
			),
			csv('consultas.csv', 'codigo_paciente;data;texto\n2;01/01/2030;Futuro\n2;;Sem data\n2;05/05/2024;\n'),
			csv('medicacoes.csv', 'codigo_paciente;medicamento;data_inicio;data_suspensao\n2;Dipirona;10/05/2024;10/05/2024\n2;;10/05/2024;\n')
		);
		const messages = plan.errors.map((e) => `${e.source}:${e.line} ${e.message}`);
		expect(messages).toEqual(
			expect.arrayContaining([
				'pacientes.csv:2 Falta o nome do paciente.',
				expect.stringMatching(/^pacientes.csv:3 O código 1 já aparece na linha 2/),
				expect.stringMatching(/^pacientes.csv:3 Data de nascimento inválida/),
				expect.stringMatching(/^pacientes.csv:3 CPF inválido/),
				expect.stringMatching(/^pacientes.csv:3 Telefone inválido/),
				expect.stringMatching(/^consultas.csv:2 A data da consulta não pode ser no futuro/),
				'consultas.csv:3 Falta a data da consulta.',
				'consultas.csv:4 Falta o texto da consulta.',
				expect.stringMatching(/^medicacoes.csv:2 A suspensão .* precisa ser depois do início/),
				'medicacoes.csv:3 Falta o nome do medicamento.'
			])
		);
		expect(plan.patients.map((p) => p.code)).toEqual(['2']);
		expect(plan.patients[0].phones).toEqual(['(21) 99999-0000', '(21) 2222-3333']);
		expect(plan.codes).toEqual(new Set(['1', '2']));
		expect(plan.encounters).toEqual([]);
		expect(plan.items).toEqual([]);
	});

	it('needs the required columns, and ignores unknown ones with a warning', async () => {
		const plan = await tables(csv('pacientes.csv', 'nome;cor favorita\nAna;azul\n'));
		expect(plan.errors.map((e) => e.message)).toEqual(['Falta a coluna “codigo”, que é obrigatória.']);
		expect(plan.warnings.map((e) => e.message)).toContain('A coluna “cor favorita” não faz parte do modelo e será ignorada.');
	});
});
