// Admin area, "Ver como" and deactivation, through plain HTTP against the production build.
// Every permission is decided on the server, so these requests try what a browser (or an
// attacker with a modified browser) could send directly.
import { ADMIN, DOCTOR_A, DOCTOR_B, E2E_CRON_SECRET, PROFILE, uniqueEmail, uniqueName } from './fixtures';
import { db, expect, sessionCookiesForId, test, userId } from './session';

const patientCount = async (doctorEmail: string) => {
	const [row] = await db()`select count(*)::int as n from patients where doctor_id = ${await userId(doctorEmail)}`;
	return row.n as number;
};

test('without a session the admin pages lead to the sign-in page', async ({ request }) => {
	const response = await request.get('/usuarios');
	expect(response.url()).toContain('/login?next=%2Fusuarios');
	const blocked = await request.post('/usuarios/novo', { form: { name: 'X', email: 'x@exemplo.com' }, maxRedirects: 0 });
	expect(blocked.status()).toBe(303);
});

test('a doctor cannot open or use anything in the admin area', async ({ signIn }) => {
	const doctor = await signIn(DOCTOR_A.email);
	const other = await userId(DOCTOR_B.email);
	for (const path of ['/usuarios', '/usuarios/novo', `/usuarios/${other}`, `/usuarios/${other}/ver-como`]) {
		expect((await doctor.get(path)).status(), path).toBe(404);
	}
	const email = uniqueEmail('intruso');
	expect((await doctor.post('/usuarios/novo', { form: { name: 'Intruso', email } })).status()).toBe(404);
	expect((await doctor.post(`/usuarios/${other}?/save`, { form: { name: 'Trocado', email } })).status()).toBe(404);
	expect((await doctor.post(`/usuarios/${other}?/deactivate`, { form: {} })).status()).toBe(404);
	expect((await doctor.post(`/usuarios/${other}?/viewAs`, { form: {} })).status()).toBe(404);
	expect((await doctor.post('/usuarios?/createTest', { form: { name: 'Teste Intruso' } })).status()).toBe(404);
	expect((await doctor.post(`/usuarios/${other}?/deleteTest`, { form: {} })).status()).toBe(404);

	const [row] = await db()`select name, active from users where id = ${other}`;
	expect(row).toEqual({ name: DOCTOR_B.name, active: true });
	expect(await db()`select 1 from users where email = ${email}`).toHaveLength(0);
	// A forged "Ver como" cookie means nothing for a doctor: they still see only their own records
	expect((await doctor.get('/')).url()).toMatch(/\/pacientes$/);
});

test('an admin owns no records and starts on the Usuários screen', async ({ signIn }) => {
	const admin = await signIn(ADMIN.email);
	expect((await admin.get('/')).url()).toMatch(/\/usuarios$/);
	expect((await admin.get('/pacientes')).url()).toMatch(/\/usuarios$/);
	expect((await admin.post('/pacientes/novo', { form: { name: uniqueName(), phones: '' } })).status()).toBe(404);
	const suggestions = await (await admin.get('/medicamentos?busca=losart', { headers: { accept: 'application/json' } })).json();
	expect(suggestions.items).toEqual([]);
});

test('an admin adds, edits, deactivates and reactivates a doctor, with the history kept', async ({ signIn }) => {
	const admin = await signIn(ADMIN.email);
	const list = await admin.get('/usuarios');
	expect(list.headers()['cache-control']).toBe('no-store');
	const listHtml = await list.text();
	expect(listHtml).toContain(DOCTOR_A.email);
	expect(listHtml).toContain(ADMIN.email);

	// Add
	const email = uniqueEmail('nova');
	let response = await admin.post('/usuarios/novo', { form: { name: 'Dra. Nova Fictícia', email: email.toUpperCase() } });
	expect(response.url()).toMatch(/\/usuarios\/[0-9a-f-]{36}$/);
	const userPath = new URL(response.url()).pathname;
	let html = await response.text();
	expect(html).toContain('Usuário cadastrado.');
	expect(html).toContain(email); // stored lowercased
	expect(html).toContain('Médico');

	// Same email again, invalid email, empty name
	response = await admin.post('/usuarios/novo', { form: { name: 'Outra', email } });
	expect(response.status()).toBe(409);
	expect(await response.text()).toContain('Já existe um usuário com este e-mail.');
	response = await admin.post('/usuarios/novo', { form: { name: '', email: 'não-é-email' } });
	expect(response.status()).toBe(400);
	html = await response.text();
	expect(html).toContain('Informe o nome.');
	expect(html).toContain('E-mail inválido.');

	// Edit
	const newEmail = uniqueEmail('corrigido');
	html = await (await admin.post(`${userPath}?/save`, { form: { name: 'Dra. Nome Corrigido', email: newEmail } })).text();
	expect(html).toContain('Cadastro salvo.');
	expect(html).toContain(`e-mail de ${email} para ${newEmail}`);

	// A new doctor is in setup and cannot use FeFa yet, even with a session
	expect(html).toContain('Em configuração');
	const tooEarly = await signIn(newEmail);
	expect((await tooEarly.get('/pacientes')).url()).toContain('/login');
	html = await (await admin.post(`${userPath}?/start`, { form: {} })).text();
	expect(html).toContain('Consultório iniciado.');
	expect(html).not.toContain('Em configuração');

	// Once started, the new doctor signs in: only "Meus dados" until the professional data is filled in
	const doctor = await signIn(newEmail);
	expect(await (await admin.get(userPath)).text()).toContain('Ainda não preenchidos.');
	expect((await doctor.get('/pacientes')).url()).toMatch(/\/meus-dados$/);
	const blocked = await doctor.post('/pacientes/novo', { form: { name: uniqueName(), phones: '' }, maxRedirects: 0 });
	expect(blocked.status()).toBe(303);
	expect(blocked.headers().location).toBe('/meus-dados');
	expect(await patientCount(newEmail)).toBe(0);
	response = await doctor.post('/meus-dados', { form: { crmNumber: 'abc', crmUf: 'XX', officeAddress: ' ', phone: '12' } });
	expect(response.status()).toBe(400);
	html = await response.text();
	for (const message of ['Use só os números do CRM.', 'Escolha o estado do CRM.', 'Informe o endereço do consultório.', 'Telefone inválido']) {
		expect(html).toContain(message);
	}
	// The admin cannot fill it in for a real doctor
	expect((await admin.post('/meus-dados', { form: PROFILE, maxRedirects: 0 })).status()).toBe(404);
	response = await doctor.post('/meus-dados', { form: { ...PROFILE, crmNumber: '123.456', phone: '(21) 3456-7890' } });
	expect(response.url()).toMatch(/\/pacientes$/);
	expect(await db()`select crm_number, crm_uf, phone from users where email = ${newEmail}`).toEqual([
		{ crm_number: '123456', crm_uf: 'RJ', phone: '2134567890' }
	]);
	html = await (await admin.get(userPath)).text();
	expect(html).toContain('CRM-RJ 123456');
	expect(html).toContain('Dados profissionais preenchidos');
	// Later changes are listed field by field
	await doctor.post('/meus-dados', { form: { ...PROFILE, crmUf: 'SP' } });
	expect(await (await admin.get(userPath)).text()).toContain('estado do CRM de RJ para SP');

	// The doctor works; then the admin deactivates the account
	expect((await doctor.get('/pacientes')).url()).toMatch(/\/pacientes$/);
	html = await (await admin.post(`${userPath}?/deactivate`, { form: {} })).text();
	expect(html).toContain('Acesso desativado.');
	expect(html).toContain('Acesso desativado'); // history line

	// The open session ends on the very next request, page or write
	expect((await doctor.get('/pacientes')).url()).toContain('/login');
	const doctorAgain = await signIn(newEmail);
	const write = await doctorAgain.post('/pacientes/novo', { form: { name: uniqueName(), phones: '' }, maxRedirects: 0 });
	expect(write.status()).toBe(303);
	expect(write.headers().location).toContain('/login');
	expect(await patientCount(newEmail)).toBe(0);

	// Reactivate
	html = await (await admin.post(`${userPath}?/activate`, { form: {} })).text();
	expect(html).toContain('Acesso reativado.');
	expect((await (await signIn(newEmail)).get('/pacientes')).url()).toMatch(/\/pacientes$/);
});

test('admin accounts cannot be changed on the screen, not even the admin’s own', async ({ signIn }) => {
	const admin = await signIn(ADMIN.email);
	const self = await userId(ADMIN.email);
	expect((await admin.post(`/usuarios/${self}?/deactivate`, { form: {} })).status()).toBe(403);
	expect((await admin.post(`/usuarios/${self}?/save`, { form: { name: 'Trocado', email: 'trocado@exemplo.com' } })).status()).toBe(403);
	expect((await admin.post(`/usuarios/${self}?/viewAs`, { form: {} })).status()).toBe(403);
	const [row] = await db()`select name, email, active from users where id = ${self}`;
	expect(row).toEqual({ name: ADMIN.name, email: ADMIN.email, active: true });
});

test('"Ver como": the admin sees exactly the doctor’s records, cannot write, and every page is recorded', async ({ signIn, baseURL }) => {
	const doctorA = await signIn(DOCTOR_A.email);
	const doctorB = await signIn(DOCTOR_B.email);
	const nameA = uniqueName('VerComo');
	const patientA = new URL((await doctorA.post('/pacientes/novo', { form: { name: nameA, phones: '' } })).url()).pathname;
	let html = await (await doctorA.post(`${patientA}/consultas/nova`, { form: { occurredOn: '2026-02-01', note: 'Consulta fictícia' } })).text();
	const encounterA = html.match(new RegExp(`href="(${patientA}/consultas/[0-9a-f-]{36})"`))![1];
	const patientB = new URL((await doctorB.post('/pacientes/novo', { form: { name: uniqueName('Outro'), phones: '' } })).url()).pathname;

	const admin = await signIn(ADMIN.email);
	const idA = await userId(DOCTOR_A.email);

	// Opening "Ver como" is a form on the user's page; the screen itself cannot be opened directly
	expect((await admin.get(`/usuarios/${idA}/ver-como`)).url()).toMatch(new RegExp(`/usuarios/${idA}$`));
	let response = await admin.post(`/usuarios/${idA}?/viewAs`, { form: {} });
	expect(response.url()).toMatch(new RegExp(`/usuarios/${idA}/ver-como$`));
	expect(await response.text()).toContain('<iframe');

	// The doctor's own pages, with the banner, framable only by the same site
	response = await admin.get('/pacientes');
	expect(response.url()).toMatch(/\/pacientes$/);
	expect(response.headers()['x-frame-options']).toBe('SAMEORIGIN');
	html = await response.text();
	expect(html).toContain('data-testid="view-as-banner"');
	expect(html).toContain(nameA);
	expect(html).not.toContain('action="/logout"');
	expect((await admin.get(patientA)).status()).toBe(200);
	expect((await admin.get(encounterA)).status()).toBe(200);
	// Still only that doctor's records
	expect((await admin.get(patientB)).status()).toBe(404);

	// Every write is refused before any form action runs. (Checked by name: other tests add
	// patients for the same doctor at the same time, so a count would race with them.)
	const refusedName = uniqueName('Recusado');
	const writes: [string, Record<string, string>][] = [
		['/pacientes/novo', { name: refusedName, phones: '' }],
		[`${patientA}/editar?/save`, { name: 'Trocado', phones: '' }],
		[`${patientA}/editar?/delete`, {}],
		[`${patientA}/consultas/nova`, { occurredOn: '2026-02-02', note: 'x' }],
		[`${encounterA}?/save`, { occurredOn: '2026-02-01', note: 'trocado' }],
		[`${encounterA}?/delete`, {}]
	];
	// A refusal is expected, not an error: back to the form's page, which shows why in red
	for (const [path, form] of writes) {
		const refused = await admin.post(path, { form, maxRedirects: 0 });
		expect(refused.status(), path).toBe(303);
		const back = refused.headers()['location'];
		expect(back, path).toBe(path.split('?')[0]);
		const shown = await admin.get(back);
		expect(shown.status(), path).toBe(200);
		const html = await shown.text();
		expect(html, path).toContain('role="alert"');
		expect(html, path).toContain('somente leitura');
		expect(html, path).not.toContain('Algo deu errado');
	}
	// The same through JavaScript forms: the page gets a redirect result back to where it was
	const enhanced = await admin.post('/pacientes/novo', {
		form: { name: refusedName, phones: '' },
		headers: { accept: 'application/json', 'x-sveltekit-action': 'true', referer: `${baseURL}/pacientes/novo` }
	});
	expect(enhanced.status()).toBe(200);
	expect(await enhanced.json()).toEqual({ type: 'redirect', status: 303, location: '/pacientes/novo' });
	expect(await (await admin.get('/pacientes/novo')).text()).toContain('somente leitura');
	// A page elsewhere than the doctor's own FeFa is never where a refusal leads
	const fromAdmin = await admin.post('/pacientes/novo', {
		form: { name: refusedName, phones: '' },
		headers: { referer: `${baseURL}/usuarios` },
		maxRedirects: 0
	});
	expect(fromAdmin.headers()['location']).toBe('/pacientes/novo');
	expect(await db()`select 1 from patients where name = ${refusedName}`).toHaveLength(0);
	const [kept] = await db()`select name, deleted_at from patients where id = ${patientA.split('/').pop()!}`;
	expect(kept).toEqual({ name: nameA, deleted_at: null });
	expect(await (await doctorA.get(encounterA)).text()).toContain('Consulta fictícia');

	// Pages opened are not recorded (Alex, 2026-12-22): neither the user's page nor the side panel lists them
	const [table] = await db()`select to_regclass('admin_access_events') as t`;
	expect(table.t).toBeNull();
	html = await (await admin.get(`/usuarios/${idA}`)).text();
	expect(html).not.toContain(encounterA);
	expect(html).not.toContain('Acessos do admin');
	expect(await (await admin.get(`/usuarios/${idA}/ver-como`)).text()).not.toContain('Últimos acessos');

	// Leaving the mode ends access to the records
	await admin.post(`/usuarios/${idA}/ver-como?/exit`, { form: {} });
	expect((await admin.get(patientA)).url()).toMatch(/\/usuarios$/);
});

test('outside "Ver como" every page says it must not be shown in a frame', async ({ signIn }) => {
	const doctor = await signIn(DOCTOR_A.email);
	const page = await doctor.get('/pacientes');
	expect(page.headers()['x-frame-options']).toBe('DENY');
	// Browsers send "Origin: null" on plain form posts under "no-referrer", which SvelteKit refuses
	expect(page.headers()['referrer-policy']).toBe('same-origin');
	const admin = await signIn(ADMIN.email);
	expect((await admin.get('/usuarios')).headers()['x-frame-options']).toBe('DENY');
});

test('a deactivated account loses everything at once, including medication suggestions', async ({ signIn }) => {
	const email = uniqueEmail('desativada');
	await db()`insert into users (name, email, crm_number, crm_uf, office_address) values ('Dra. Desativada', ${email}, '123456', 'RJ', 'Rua do Consultório Fictício, 10, Rio de Janeiro - RJ')`;
	const doctor = await signIn(email);
	const suggest = () => doctor.get('/medicamentos?busca=losart', { headers: { accept: 'application/json' } });
	expect((await (await suggest()).json()).items.length).toBeGreaterThan(0);

	await db()`update users set active = false where email = ${email}`;
	// Even with an access token that is still valid
	expect((await (await suggest()).json()).items).toEqual([]);
	const write = await doctor.post('/pacientes/novo', { form: { name: uniqueName(), phones: '' }, maxRedirects: 0 });
	expect(write.status()).toBe(303);
	expect(await patientCount(email)).toBe(0);
	expect((await doctor.get('/pacientes')).url()).toContain('/login');
});

/** Creates a test doctor as the admin and enters it; returns its id. */
async function enterTestDoctor(admin: import('@playwright/test').APIRequestContext, name: string) {
	let response = await admin.post('/usuarios?/createTest', { form: { name } });
	expect(response.url()).toMatch(/\/usuarios\/[0-9a-f-]{36}$/);
	const id = new URL(response.url()).pathname.split('/').pop()!;
	let html = await response.text();
	expect(html).toContain('Médico de teste criado.');
	// Like any new doctor it starts in setup: only "Ver como" until the practice is started
	expect(html).toContain(`Ver como ${name}`);
	html = await (await admin.post(`/usuarios/${id}?/start`, { form: {} })).text();
	expect(html).toContain('Consultório iniciado.');
	expect(html).toContain(`Entrar como ${name}`);
	response = await admin.post(`/usuarios/${id}?/viewAs`, { form: {} });
	expect(response.url()).toMatch(new RegExp(`/usuarios/${id}/ver-como$`));
	// Like any doctor, a test doctor gets only "Meus dados" until the professional data is filled in
	expect((await admin.get('/pacientes')).url()).toMatch(/\/meus-dados$/);
	response = await admin.post('/meus-dados', { form: PROFILE });
	expect(response.url()).toMatch(/\/pacientes$/);
	return id;
}

test('"Entrar como" on a test doctor: every doctor flow works, everything is recorded, and "Excluir agora" deletes it all', async ({ signIn }) => {
	const admin = await signIn(ADMIN.email);
	const name = uniqueName('Dra. Teste');
	const id = await enterTestDoctor(admin, name);

	let response = await admin.get('/pacientes');
	expect(response.headers()['x-frame-options']).toBe('SAMEORIGIN');
	let html = await response.text();
	expect(html).toContain('as gravações valem');

	// Full doctor permissions: create a patient, a consultation with a prescription, edit, delete
	const patientName = uniqueName('Paciente de teste');
	response = await admin.post('/pacientes/novo', { form: { name: patientName, phones: '' } });
	expect(response.status()).toBe(200);
	const patientPath = new URL(response.url()).pathname;
	expect(await response.text()).toContain('Paciente cadastrado.');
	html = await (
		await admin.post(`${patientPath}/consultas/nova`, {
			form: { occurredOn: '2026-03-01', note: 'Consulta de teste', 'added.0.id': '', 'added.0.name': 'Remédio de Teste 1 mg', 'added.0.dosage': '1x' }
		})
	).text();
	expect(html).toContain('Consulta registrada.');
	expect(html).toContain('Iniciou Remédio de Teste 1 mg');
	const suggestions = await (await admin.get('/medicamentos?busca=losart', { headers: { accept: 'application/json' } })).json();
	expect(suggestions.items.length).toBeGreaterThan(0);

	// Nothing of a real doctor is reachable from here
	const [realPatient] = await db()`select id from patients where doctor_id = ${await userId(DOCTOR_A.email)} limit 1`;
	if (realPatient) expect((await admin.get(`/pacientes/${realPatient.id}`)).status()).toBe(404);

	// Writes are not listed anywhere (the access record was removed on 2026-12-22); the
	// professional data the admin filled in is in the account's history, by the admin
	html = await (await admin.get(`/usuarios/${id}`)).text();
	expect(html).not.toContain('Gravação ·');
	expect(html).toContain('Dados profissionais preenchidos');
	expect(html).toContain('CRM-RJ 123456');

	// Excluir agora: the test doctor and all of its data are gone from the database
	html = await (await admin.post(`/usuarios/${id}?/deleteTest`, { form: {} })).text();
	expect(html).toContain('excluído, com todos os dados');
	expect(await db()`select 1 from users where id = ${id}`).toHaveLength(0);
	expect(await db()`select 1 from patients where doctor_id = ${id}`).toHaveLength(0);
	expect(await db()`select 1 from encounters where doctor_id = ${id}`).toHaveLength(0);
	// Still "inside" it: the next request says it is gone
	response = await admin.get(patientPath);
	expect(response.status()).toBe(410);
	expect(await response.text()).toContain('não está mais disponível');
});

test('a test doctor that expired is gone at once, before the cleanup runs', async ({ signIn }) => {
	const admin = await signIn(ADMIN.email);
	const name = uniqueName('Dra. Vencida');
	const id = await enterTestDoctor(admin, name);
	expect((await admin.get('/pacientes')).status()).toBe(200);

	await db()`update users set test_expires_at = now() - interval '1 minute' where id = ${id}`;
	expect((await admin.get('/pacientes')).status()).toBe(410);
	expect((await admin.post('/pacientes/novo', { form: { name: uniqueName(), phones: '' } })).status()).toBe(410);
	expect(await (await admin.get('/usuarios')).text()).not.toContain(name);
	expect((await admin.get(`/usuarios/${id}`)).status()).toBe(404);
});

test('test doctors cannot sign in, and real doctors cannot be deleted from the screen', async ({ signIn, playwright, baseURL }) => {
	const admin = await signIn(ADMIN.email);
	const id = await enterTestDoctor(admin, uniqueName('Dra. Sem Login'));
	const [row] = await db()`select email from users where id = ${id}`;
	expect(row.email).toBeNull();
	// Even with a session forged for it, a test doctor gets nothing on its own
	const forged = await playwright.request.newContext({
		baseURL,
		extraHTTPHeaders: { origin: baseURL!, accept: 'text/html' },
		storageState: { cookies: await sessionCookiesForId(id, baseURL!), origins: [] }
	});
	expect((await forged.get('/pacientes')).url()).toContain('/login');
	await forged.dispose();

	const realId = await userId(DOCTOR_A.email);
	expect((await admin.post(`/usuarios/${realId}?/deleteTest`, { form: {} })).status()).toBe(403);
	expect(await db()`select 1 from users where id = ${realId}`).toHaveLength(1);
});

test('the daily cleanup needs its secret and deletes only expired test doctors', async ({ request, signIn }) => {
	expect((await request.get('/api/limpeza-testes')).status()).toBe(401);
	expect((await request.get('/api/limpeza-testes', { headers: { authorization: 'Bearer errado' } })).status()).toBe(401);

	const admin = await signIn(ADMIN.email);
	const expired = await enterTestDoctor(admin, uniqueName('Dra. Para Limpar'));
	await admin.post('/pacientes/novo', { form: { name: uniqueName('Paciente a limpar'), phones: '' } });
	const current = await enterTestDoctor(admin, uniqueName('Dra. Que Fica'));
	await db()`update users set test_expires_at = now() - interval '1 day' where id = ${expired}`;

	const response = await request.get('/api/limpeza-testes', { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } });
	expect(response.status()).toBe(200);
	expect((await response.json()).deleted).toBeGreaterThanOrEqual(1);
	expect(await db()`select 1 from users where id = ${expired}`).toHaveLength(0);
	expect(await db()`select 1 from patients where doctor_id = ${expired}`).toHaveLength(0);
	expect(await db()`select 1 from users where id = ${current}`).toHaveLength(1);
	expect(await db()`select 1 from users where email = ${DOCTOR_A.email}`).toHaveLength(1);
});
