// The import file (Alex, 2026-12-23): the columns an admin fills in to bring an existing
// practice's records into a doctor in setup. Shared by the server (reading the file, building the
// template) and the import page (explaining the columns).

export type SheetKey = 'patients' | 'encounters' | 'medications';

export type ColumnSpec = {
	/** Column title in the template; matched ignoring case, accents, spaces, hyphens and underscores. */
	title: string;
	/** Other titles accepted for the same column. */
	aliases?: string[];
	required: boolean;
	/** What goes in it, shown on the import page. */
	help: string;
};

export type SheetSpec = {
	key: SheetKey;
	/** Sheet name in the Excel file, and the start of a CSV file's name. */
	title: string;
	/** Other sheet names accepted. */
	aliases: string[];
	columns: Record<string, ColumnSpec>;
};

export const PATIENT_COLUMNS = {
	code: {
		title: 'codigo',
		aliases: ['codigo_paciente', 'id', 'prontuario'],
		required: true,
		help: 'Código do paciente no sistema antigo (por exemplo o número do prontuário). Único no arquivo; consultas e medicações usam este código.'
	},
	name: { title: 'nome', aliases: ['nome_paciente', 'paciente'], required: true, help: 'Nome completo.' },
	birthDate: {
		title: 'data_nascimento',
		aliases: ['nascimento', 'data_de_nascimento', 'dt_nascimento'],
		required: false,
		help: 'dd/mm/aaaa (ou célula de data do Excel).'
	},
	cpf: { title: 'cpf', required: false, help: 'Com ou sem pontos e traço. CPF repetido entra assim mesmo, marcado como possível duplicado.' },
	phones: { title: 'telefones', aliases: ['telefone', 'celular', 'fone'], required: false, help: 'Com DDD. Mais de um: separe com ponto e vírgula.' },
	address: { title: 'endereco', aliases: ['endereco_completo'], required: false, help: 'Endereço completo, em uma célula. Necessário para imprimir receita.' },
	note: { title: 'observacoes', aliases: ['observacao', 'obs', 'notas'], required: false, help: 'Observações sobre o paciente.' }
} satisfies Record<string, ColumnSpec>;

export const ENCOUNTER_COLUMNS = {
	patientCode: { title: 'codigo_paciente', aliases: ['codigo', 'paciente', 'prontuario'], required: true, help: 'O código do paciente, como na aba Pacientes.' },
	date: { title: 'data', aliases: ['data_consulta', 'data_da_consulta'], required: true, help: 'Dia da consulta, dd/mm/aaaa.' },
	text: { title: 'texto', aliases: ['anotacao', 'anotacoes', 'evolucao', 'descricao'], required: true, help: 'O que foi registrado na consulta.' }
} satisfies Record<string, ColumnSpec>;

export const MEDICATION_COLUMNS = {
	patientCode: { title: 'codigo_paciente', aliases: ['codigo', 'paciente', 'prontuario'], required: true, help: 'O código do paciente, como na aba Pacientes.' },
	name: { title: 'medicamento', aliases: ['nome', 'remedio', 'medicacao'], required: true, help: 'Nome e dose, por exemplo “Losartana potássica 50 mg, comprimido”.' },
	dosage: { title: 'posologia', aliases: ['dose', 'como_tomar'], required: false, help: 'Como tomar.' },
	startedOn: { title: 'data_inicio', aliases: ['inicio', 'data_de_inicio'], required: true, help: 'Dia em que começou, dd/mm/aaaa.' },
	stoppedOn: {
		title: 'data_suspensao',
		aliases: ['suspensao', 'data_fim', 'fim', 'data_de_suspensao'],
		required: false,
		help: 'Dia em que foi suspenso. Vazio: o paciente ainda toma.'
	},
	otherDoctor: {
		title: 'outro_medico',
		aliases: ['prescrito_por', 'prescrito_por_outro_medico'],
		required: false,
		help: 'Nome do médico, quando foi outro médico que receitou.'
	}
} satisfies Record<string, ColumnSpec>;

export const SHEETS: SheetSpec[] = [
	{ key: 'patients', title: 'Pacientes', aliases: ['paciente'], columns: PATIENT_COLUMNS },
	{ key: 'encounters', title: 'Consultas', aliases: ['consulta'], columns: ENCOUNTER_COLUMNS },
	{ key: 'medications', title: 'Medicacoes', aliases: ['medicacao', 'medicamentos', 'medicamento', 'prescricao', 'prescricoes'], columns: MEDICATION_COLUMNS }
];

/** Vercel accepts request bodies up to 4.5 MB: the files of one import add up to at most this. */
export const MAX_IMPORT_BYTES = 4 * 1024 * 1024;

/** "Data de nascimento", "data-nascimento", "DATA_NASCIMENTO" -> "datanascimento". */
export function headerKey(title: string): string {
	return title
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '');
}
