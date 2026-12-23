// Practice setup and data import (Alex, 2026-12-23), through plain HTTP against the production
// build: only an admin imports, only into a doctor in setup; the doctor cannot sign in until the
// practice is started, and nothing can be imported after that. Fictional data only.
import type { APIRequestContext } from '@playwright/test';
import { ADMIN, DOCTOR_A, uniqueEmail, uniqueName } from './fixtures';
import { db, expect, test, userId } from './session';

const csvForm = (files: Record<string, string>, extra: Record<string, string> = {}) => {
	const form = new FormData();
	for (const [name, content] of Object.entries(files)) form.append('files', new Blob([content], { type: 'text/csv' }), name);
	for (const [key, value] of Object.entries(extra)) form.append(key, value);
	return form;
};

async function newDoctor(admin: APIRequestContext) {
	const email = uniqueEmail('importada');
	const name = uniqueName('Dra. Importada');
	const response = await admin.post('/usuarios/novo', { form: { name, email } });
	expect(response.url()).toMatch(/\/usuarios\/[0-9a-f-]{36}$/);
	return { id: new URL(response.url()).pathname.split('/').pop()!, email, name, html: await response.text() };
}

test('an admin imports a practice into a new doctor, checks it with "Ver como", then starts the practice', async ({ signIn }) => {
	const admin = await signIn(ADMIN.email);
	const doctor = await newDoctor(admin);
	expect(doctor.html).toContain('Configuração do consultório');
	expect(doctor.html).toContain(`Ver como ${doctor.name}`);

	// The template
	const template = await admin.get('/usuarios/modelo-importacao');
	expect(template.status()).toBe(200);
	expect(template.headers()['content-type']).toContain('spreadsheetml');
	expect((await template.body()).subarray(0, 2).toString()).toBe('PK');

	const patientA = uniqueName('Paciente Importada');
	const patientB = uniqueName('Paciente Repetida');
	const files = {
		'pacientes.csv': `codigo;nome;cpf\n1;${patientA};529.982.247-25\n2;${patientB};52998224725\n`,
		'consultas.csv': 'codigo_paciente;data;texto\n1;10/02/2024;Consulta importada do sistema antigo\n',
		'medicacoes.csv': 'codigo_paciente;medicamento;posologia;data_inicio\n1;Losartana potássica 50 mg, comprimido;1 pela manhã;10/02/2024\n'
	};
	const importPage = `/usuarios/${doctor.id}/importar`;
	expect(await (await admin.get(importPage)).text()).toContain('Importar dados de consultório');

	// A file with an error: listed by line, no button to import, nothing written
	let response = await admin.post(`${importPage}?/preview`, {
		multipart: csvForm({ 'consultas.csv': 'codigo_paciente;data;texto\n77;31/02/2024;Data impossível\n' })
	});
	let html = await response.text();
	expect(html).toContain('consultas.csv, linha 2');
	expect(html).toContain('Data inválida');
	expect(html).not.toContain('data-testid="import-commit"');

	// The real files: preview, then import with the hash of what was previewed
	html = await (await admin.post(`${importPage}?/preview`, { multipart: csvForm(files) })).text();
	expect(html).toContain('possível duplicado');
	const sha256 = /name="sha256" value="([0-9a-f]{64})"/.exec(html)?.[1];
	expect(sha256).toBeTruthy();
	expect(await db()`select 1 from patients where doctor_id = ${doctor.id}`).toHaveLength(0);

	// Different files than the ones previewed are refused
	response = await admin.post(`${importPage}?/commit`, { multipart: csvForm({ 'pacientes.csv': files['pacientes.csv'] }, { sha256: sha256! }) });
	expect(response.status()).toBe(409);

	response = await admin.post(`${importPage}?/commit`, { multipart: csvForm(files, { sha256: sha256! }) });
	expect(response.url()).toMatch(new RegExp(`/usuarios/${doctor.id}$`));
	html = await response.text();
	expect(html).toContain('Importação concluída: 2 pacientes');
	expect(html).toContain('Dados importados de');
	const rows = await db()`select name from patients where doctor_id = ${doctor.id} order by name`;
	expect(rows.map((r) => r.name).sort()).toEqual([patientA, patientB].sort());

	// The doctor cannot use FeFa yet, even with a session
	const tooEarly = await signIn(doctor.email);
	expect((await tooEarly.get('/pacientes')).url()).toContain('/login');

	// "Ver como" shows the imported records directly (no "Meus dados" yet), read-only
	response = await admin.post(`/usuarios/${doctor.id}?/viewAs`, { form: {} });
	expect(response.url()).toMatch(/\/ver-como$/);
	html = await (await admin.get('/pacientes')).text();
	expect(html).toContain(patientA);
	expect(html).toContain(patientB);
	const [a] = await db()`select id from patients where doctor_id = ${doctor.id} and name = ${patientA}`;
	html = await (await admin.get(`/pacientes/${a.id}`)).text();
	expect(html).toContain('Possível duplicado');
	expect(html).toContain(patientB);
	expect(html).toContain('Losartana potássica 50 mg, comprimido');
	const write = await admin.post('/pacientes/novo', { form: { name: uniqueName(), phones: '' }, maxRedirects: 0 });
	expect(write.status()).toBe(303);
	await admin.post(`/usuarios/${doctor.id}/ver-como?/exit`, { form: {} });

	// Start: the doctor gets in, and no more imports
	html = await (await admin.post(`/usuarios/${doctor.id}?/start`, { form: {} })).text();
	expect(html).toContain('Consultório iniciado.');
	expect(html).toContain('Consultório iniciado'); // history line
	expect((await (await signIn(doctor.email)).get('/pacientes')).url()).toMatch(/\/meus-dados$/);
	expect(await (await admin.get(importPage)).text()).toContain('Depois de iniciar, não é mais possível importar');
	response = await admin.post(`${importPage}?/preview`, { multipart: csvForm(files) });
	expect(response.status()).toBe(403);
	response = await admin.post(`${importPage}?/commit`, { multipart: csvForm(files, { sha256: sha256! }) });
	expect(response.status()).toBe(403);
	expect((await admin.post(`/usuarios/${doctor.id}?/start`, { form: {} })).status()).toBe(403);
	const [{ n }] = await db()`select count(*)::int as n from patients where doctor_id = ${doctor.id}`;
	expect(n).toBe(2);
});

test('a doctor cannot reach the import, and an admin cannot import into a doctor that already works', async ({ signIn }) => {
	const doctorA = await signIn(DOCTOR_A.email);
	const admin = await signIn(ADMIN.email);
	const target = await newDoctor(admin);
	const files = { 'pacientes.csv': `codigo;nome\n1;${uniqueName()}\n` };
	expect((await doctorA.get(`/usuarios/${target.id}/importar`)).status()).toBe(404);
	expect((await doctorA.get('/usuarios/modelo-importacao')).status()).toBe(404);
	expect((await doctorA.post(`/usuarios/${target.id}/importar?/preview`, { multipart: csvForm(files) })).status()).toBe(404);
	expect((await doctorA.post(`/usuarios/${target.id}?/start`, { form: {} })).status()).toBe(404);

	// Doctor A existed before setup: it counts as started
	const idA = await userId(DOCTOR_A.email);
	expect((await admin.post(`/usuarios/${idA}/importar?/preview`, { multipart: csvForm(files) })).status()).toBe(403);
	expect(await db()`select 1 from import_batches where doctor_id = ${idA}`).toHaveLength(0);
	const [row] = await db()`select started_at from users where id = ${target.id}`;
	expect(row.started_at).toBeNull();
});
