// End-to-end checks of the built server through plain HTTP and HTML forms, the way a browser
// without JavaScript would use it. They need no browser, so they run in any environment.
import { DOCTOR_A, DOCTOR_B, uniqueName } from './fixtures';
import { expect, test } from './session';

function hiddenValue(html: string, name: string) {
	const match = html.match(new RegExp(`name="${name}" value="([^"]*)"`));
	if (!match) throw new Error(`hidden field ${name} not found`);
	return match[1];
}

test('health check reaches the database', async ({ request }) => {
	const response = await request.get('/healthz');
	expect(response.status()).toBe(200);
	expect(await response.json()).toEqual({ ok: true, migrations: 13 });
});

test('pages need a signed-in doctor', async ({ request }) => {
	const response = await request.get('/pacientes/novo');
	expect(response.url()).toContain('/login?next=%2Fpacientes%2Fnovo');
	const blocked = await request.post('/pacientes/novo', { form: { name: 'X' }, maxRedirects: 0 });
	expect(blocked.status()).toBe(303);
});

test('Google and email with password are the only ways to sign in', async ({ request }) => {
	// The old sign-in without Google is gone from the app, also in test builds
	const response = await request.post('/login?/dev', { form: { email: DOCTOR_A.email } });
	expect(response.status()).toBe(404);
	expect(response.headers()['set-cookie'] ?? '').not.toContain('fefa_access');
	expect(await (await request.get('/login')).text()).not.toContain('Entrar sem Google');
	// Without a Google client configured, a Google sign-in cannot succeed either
	const google = await request.post('/login?/google', { form: { credential: 'forged' } });
	expect(google.status()).toBe(401);
	// An email alone never signs in: an account without a password cannot use the password form
	const noPassword = await request.post('/login?/senha', { form: { email: DOCTOR_A.email, password: '' } });
	expect(noPassword.status()).toBe(401);
	expect(noPassword.headers()['set-cookie'] ?? '').not.toContain('fefa_access');
});

test('cross-site form posts are refused', async ({ playwright }) => {
	const request = await playwright.request.newContext({ extraHTTPHeaders: { origin: 'https://evil.example', accept: 'text/html' } });
	const response = await request.post('/login?/google', { form: { credential: 'x' } });
	expect(response.status()).toBe(403);
	await request.dispose();
});

test('patient and consultation lifecycle', async ({ signIn }) => {
	const request = await signIn(DOCTOR_A.email);
	const name = uniqueName();

	// Create
	let response = await request.post('/pacientes/novo', {
		form: { name, birthDate: '1975-03-02', cpf: '', phones: '(21) 99876-5432', address: 'Rua Fictícia, 1', note: '' }
	});
	expect(response.ok()).toBe(true);
	const patientUrl = new URL(response.url()).pathname;
	expect(patientUrl).toMatch(/^\/pacientes\/[0-9a-f-]{36}$/);
	let html = await response.text();
	expect(html).toContain(name);
	expect(html).toContain('Paciente cadastrado.');
	expect(response.headers()['cache-control']).toBe('no-store');
	expect(response.headers()['x-frame-options']).toBe('DENY');

	// Same name again: warned, not blocked
	response = await request.post('/pacientes/novo', { form: { name, phones: '' } });
	expect(response.status()).toBe(409);
	expect(await response.text()).toContain('Já existe paciente com o mesmo nome ou CPF');
	response = await request.post('/pacientes/novo', { form: { name, phones: '', confirmDuplicate: 'yes' } });
	expect(new URL(response.url()).pathname).not.toBe(patientUrl);

	// Invalid input is rejected with field messages
	response = await request.post(`${patientUrl}/editar?/save`, {
		form: { name: '', cpf: '111.111.111-11', phones: '12', updatedAt: '' }
	});
	expect(response.status()).toBe(400);
	html = await response.text();
	expect(html).toContain('Informe o nome');
	expect(html).toContain('CPF inválido');

	// Search
	html = await (await request.get(`/pacientes?busca=${encodeURIComponent(name.toLowerCase())}`)).text();
	expect(html).toContain('2 resultados');
	html = await (await request.get('/pacientes?busca=99876')).text();
	expect(html).toContain(name);

	// Consultation: add, edit, history, stale edit, delete
	response = await request.post(`${patientUrl}/consultas/nova`, { form: { occurredOn: '2026-05-04', note: 'Queixa fictícia.\nConduta fictícia.' } });
	html = await response.text();
	expect(new URL(response.url()).pathname).toBe(patientUrl);
	expect(html).toContain('Consulta registrada.');
	expect(html).toContain('Conduta fictícia.');
	const encounterPath = html.match(new RegExp(`href="(${patientUrl}/consultas/[0-9a-f-]{36})"`))![1];

	let page = await (await request.get(encounterPath)).text();
	const firstVersion = hiddenValue(page, 'updatedAt');
	response = await request.post(`${encounterPath}?/save`, { form: { occurredOn: '2026-05-04', note: 'Texto revisado.', updatedAt: firstVersion } });
	expect(await response.text()).toContain('Texto revisado.');

	page = await (await request.get(encounterPath)).text();
	expect(page).toContain('Alterada');
	expect(page).toContain('Conduta fictícia.');

	response = await request.post(`${encounterPath}?/save`, { form: { occurredOn: '2026-05-04', note: 'Outra aba.', updatedAt: firstVersion } });
	expect(response.status()).toBe(409);
	expect(await response.text()).toContain('foi alterada em outra janela');

	response = await request.post(`${encounterPath}?/delete`, { form: {} });
	html = await response.text();
	expect(html).toContain('Consulta excluída.');
	expect(html).not.toContain('Texto revisado.');
	expect((await request.get(encounterPath)).status()).toBe(404);
});

test("a doctor cannot open or change another doctor's patient", async ({ signIn }) => {
	const a = await signIn(DOCTOR_A.email);
	const b = await signIn(DOCTOR_B.email);

	const name = uniqueName('Privado');
	const created = await a.post('/pacientes/novo', { form: { name, phones: '' } });
	const patientUrl = new URL(created.url()).pathname;

	expect((await b.get(patientUrl)).status()).toBe(404);
	expect((await b.get(`${patientUrl}/editar`)).status()).toBe(404);
	expect((await b.post(`${patientUrl}/consultas/nova`, { form: { occurredOn: '2026-01-01', note: 'x' } })).status()).toBe(404);
	expect((await b.post(`${patientUrl}/editar?/delete`, { form: {} })).status()).toBe(404);
	expect(await (await b.get(`/pacientes?busca=${encodeURIComponent(name)}`)).text()).toContain('Nenhum paciente encontrado');
	expect((await a.get(patientUrl)).status()).toBe(200);

});

test('signing out ends the session', async ({ signIn }) => {
	const request = await signIn(DOCTOR_A.email);
	const response = await request.post('/logout', { form: {} });
	expect(response.url()).toContain('/login');
	expect((await request.get('/pacientes')).url()).toContain('/login');
});

function currentItemIds(html: string) {
	return [...html.matchAll(/name="current\.([0-9a-f-]{36})\.action"/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
}

test('prescription: start, stop and change medications through encounters', async ({ signIn }) => {
	const request = await signIn(DOCTOR_A.email);
	const created = await request.post('/pacientes/novo', { form: { name: uniqueName('Prescrição'), phones: '' } });
	const patientUrl = new URL(created.url()).pathname;
	expect(await created.text()).toContain('Nenhum remédio em uso registrado.');

	// Suggestions come from the shared catalog from the first visit
	const suggestions = await (await request.get('/medicamentos?busca=losart', { headers: { accept: 'application/json' } })).json();
	expect(suggestions.items[0].name).toBe('Losartana potássica 50 mg, comprimido');

	// A note is needed unless the encounter changes the prescription
	let response = await request.post(`${patientUrl}/consultas/nova`, { form: { occurredOn: '2026-01-10', note: '' } });
	expect(response.status()).toBe(400);
	expect(await response.text()).toContain('Escreva o conteúdo da consulta ou altere a prescrição.');

	// First encounter: two medications, one of them from another doctor, no note
	response = await request.post(`${patientUrl}/consultas/nova`, {
		form: {
			occurredOn: '2026-01-10',
			note: '',
			'added.0.id': '',
			'added.0.name': suggestions.items[0].name,
			'added.0.medicationId': suggestions.items[0].id,
			'added.0.dosage': '1 comprimido pela manhã',
			'added.1.id': '',
			'added.1.name': 'Remédio Fictício 10 mg',
			'added.1.dosage': '1 cápsula à noite',
			'added.1.fromOther': 'on',
			'added.1.otherDoctorName': 'Dra. Outra'
		}
	});
	let html = await response.text();
	expect(new URL(response.url()).pathname).toBe(patientUrl);
	expect(html).toContain('Prescrição atual');
	expect(html).toContain('Iniciou Losartana potássica 50 mg, comprimido');
	expect(html).toContain('outro médico: Dra. Outra');

	// Second encounter: stop the other doctor's medication and change the Losartana dose
	const form = await (await request.get(`${patientUrl}/consultas/nova`)).text();
	const [first, second] = currentItemIds(form);
	const losartanaId = form.indexOf(`current.${first}.action`) < form.indexOf('Remédio Fictício') ? first : second;
	const otherId = losartanaId === first ? second : first;
	response = await request.post(`${patientUrl}/consultas/nova`, {
		form: {
			occurredOn: '2026-02-10',
			note: 'Retorno fictício.',
			[`current.${losartanaId}.action`]: 'change',
			[`current.${losartanaId}.name`]: 'Losartana potássica 100 mg',
			[`current.${losartanaId}.dosage`]: '1 comprimido pela manhã',
			[`current.${otherId}.action`]: 'stop'
		}
	});
	html = await response.text();
	expect(html).toContain('Losartana potássica 50 mg, comprimido → Losartana potássica 100 mg');
	expect(html).toContain('Suspendeu Remédio Fictício 10 mg');
	expect(html).toContain('Ver prescrição após esta consulta (1)');
	const current = html.slice(html.indexOf('data-testid="current-prescription"'), html.indexOf('id="history-title"'));
	expect(current).toContain('Losartana potássica 100 mg');
	expect(current).not.toContain('Remédio Fictício 10 mg');

	// Deleting the second encounter warns, then undoes its changes
	const secondPath = html.match(new RegExp(`href="(${patientUrl}/consultas/[0-9a-f-]{36})"`))![1];
	const editPage = await (await request.get(secondPath)).text();
	expect(editPage).toContain('excluir esta consulta não pode ser desfeito');
	expect(editPage).toContain('Remédio Fictício 10 mg volta para a prescrição');
	html = await (await request.post(`${secondPath}?/delete`, { form: {} })).text();
	expect(html).toContain('Consulta excluída.');
	const after = html.slice(html.indexOf('data-testid="current-prescription"'), html.indexOf('id="history-title"'));
	expect(after).toContain('Losartana potássica 50 mg, comprimido');
	expect(after).toContain('Remédio Fictício 10 mg');
});

test("a doctor cannot see or use another doctor's medications or prescription", async ({ signIn }) => {
	const a = await signIn(DOCTOR_A.email);
	const b = await signIn(DOCTOR_B.email);

	const secretName = `Remédio Sigiloso ${Math.random().toString(36).slice(2, 8)}`;
	const patientA = new URL((await a.post('/pacientes/novo', { form: { name: uniqueName('Sigilo'), phones: '' } })).url()).pathname;
	let html = await (
		await a.post(`${patientA}/consultas/nova`, {
			form: { occurredOn: '2026-01-10', note: '', 'added.0.id': '', 'added.0.name': secretName, 'added.0.dosage': 'x' }
		})
	).text();
	const encounterA = html.match(new RegExp(`href="(${patientA}/consultas/[0-9a-f-]{36})"`))![1];
	const mine = await (await a.get(`/medicamentos?busca=${encodeURIComponent(secretName)}`, { headers: { accept: 'application/json' } })).json();
	expect(mine.items).toHaveLength(1);
	const [itemA] = currentItemIds(await (await a.get(`${patientA}/consultas/nova`)).text());

	// B does not get A's medication as a suggestion
	const theirs = await (await b.get(`/medicamentos?busca=${encodeURIComponent(secretName)}`, { headers: { accept: 'application/json' } })).json();
	expect(theirs.items).toEqual([]);

	// B cannot open, change or delete A's encounters or prescription
	expect((await b.get(encounterA)).status()).toBe(404);
	expect((await b.get(`${patientA}/consultas/nova`)).status()).toBe(404);
	expect((await b.post(`${encounterA}?/save`, { form: { occurredOn: '2026-01-10', note: 'x', [`current.${itemA}.action`]: 'stop' } })).status()).toBe(404);
	expect((await b.post(`${encounterA}?/delete`, { form: {} })).status()).toBe(404);

	// B using A's medication or item ids on B's own patient does not reach them
	const patientB = new URL((await b.post('/pacientes/novo', { form: { name: uniqueName('Outro'), phones: '' } })).url()).pathname;
	const refused = await b.post(`${patientB}/consultas/nova`, {
		form: { occurredOn: '2026-01-11', note: 'x', [`current.${itemA}.action`]: 'stop' }
	});
	expect(refused.status()).toBe(409);
	html = await (
		await b.post(`${patientB}/consultas/nova`, {
			form: { occurredOn: '2026-01-11', note: '', 'added.0.id': '', 'added.0.name': 'Outro nome', 'added.0.medicationId': mine.items[0].id }
		})
	).text();
	expect(html).toContain('Iniciou Outro nome');
	expect(html).not.toContain(secretName);

	// A's prescription is unchanged
	html = await (await a.get(patientA)).text();
	expect(html.slice(html.indexOf('data-testid="current-prescription"'), html.indexOf('id="history-title"'))).toContain(secretName);

});

test('"Alterar prescrição" opens a screen with only the date and the prescription', async ({ signIn }) => {
	const request = await signIn(DOCTOR_A.email);
	const created = await request.post('/pacientes/novo', { form: { name: uniqueName('Só prescrição'), phones: '' } });
	const patientUrl = new URL(created.url()).pathname;
	expect(await created.text()).toContain(`href="${patientUrl}/prescricao/nova"`);

	let html = await (await request.get(`${patientUrl}/prescricao/nova`)).text();
	expect(html).toContain('Alterar prescrição');
	expect(html).toContain('Data da alteração');
	expect(html).not.toContain('name="note"');
	expect(html).not.toContain('Conteúdo da consulta');

	// Nothing to save when nothing changes
	let response = await request.post(`${patientUrl}/prescricao/nova`, { form: { occurredOn: '2026-04-01' } });
	expect(response.status()).toBe(400);
	expect(await response.text()).toContain('Nada mudou na prescrição.');

	// A note sent anyway is not saved
	response = await request.post(`${patientUrl}/prescricao/nova`, {
		form: { occurredOn: '2026-04-01', note: 'Texto que não deve aparecer', 'added.0.id': '', 'added.0.name': 'Remédio Fictício 5 mg', 'added.0.dosage': '1 cp ao dia' }
	});
	html = await response.text();
	expect(new URL(response.url()).pathname).toBe(patientUrl);
	expect(html).toContain('Prescrição alterada.');
	expect(html).toContain('data-testid="prescription-change-label"');
	expect(html).toContain('Iniciou Remédio Fictício 5 mg');
	expect(html).not.toContain('Texto que não deve aparecer');

	// Editing it shows the same short form; deleting it undoes its change
	const changePath = html.match(new RegExp(`href="(${patientUrl}/consultas/[0-9a-f-]{36})"`))![1];
	html = await (await request.get(changePath)).text();
	expect(html).toContain('Editar alteração de prescrição');
	expect(html).not.toContain('name="note"');
	expect(html).toContain('excluir esta alteração de prescrição não pode ser desfeito');
	html = await (await request.post(`${changePath}?/delete`, { form: {} })).text();
	expect(html).toContain('Alteração de prescrição excluída.');
	expect(html).toContain('Nenhum remédio em uso registrado.');

	// Another doctor cannot open or use the screen for this patient
	const other = await signIn(DOCTOR_B.email);
	expect((await other.get(`${patientUrl}/prescricao/nova`)).status()).toBe(404);
	const refused = await other.post(`${patientUrl}/prescricao/nova`, {
		form: { occurredOn: '2026-04-02', 'added.0.id': '', 'added.0.name': 'Intruso', 'added.0.dosage': 'x' }
	});
	expect(refused.status()).toBe(404);
});
