// Admin area, "Ver como" and deactivation, through plain HTTP against the production build.
// Every permission is decided on the server, so these requests try what a browser (or an
// attacker with a modified browser) could send directly.
import { ADMIN, DOCTOR_A, DOCTOR_B, uniqueEmail, uniqueName } from './fixtures';
import { db, expect, test, userId } from './session';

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

	// The new doctor signs in and works; then the admin deactivates the account
	const doctor = await signIn(newEmail);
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

test('"Ver como": the admin sees exactly the doctor’s records, cannot write, and every page is recorded', async ({ signIn }) => {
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

	// Every write is refused before any form action runs
	const before = await patientCount(DOCTOR_A.email);
	const writes: [string, Record<string, string>][] = [
		['/pacientes/novo', { name: uniqueName(), phones: '' }],
		[`${patientA}/editar?/save`, { name: 'Trocado', phones: '' }],
		[`${patientA}/editar?/delete`, {}],
		[`${patientA}/consultas/nova`, { occurredOn: '2026-02-02', note: 'x' }],
		[`${encounterA}?/save`, { occurredOn: '2026-02-01', note: 'trocado' }],
		[`${encounterA}?/delete`, {}]
	];
	for (const [path, form] of writes) {
		const refused = await admin.post(path, { form });
		expect(refused.status(), path).toBe(403);
		expect(await refused.text(), path).toContain('somente leitura');
	}
	// The same through JavaScript forms: the page gets an error result to show
	const enhanced = await admin.post('/pacientes/novo', {
		form: { name: uniqueName(), phones: '' },
		headers: { accept: 'application/json', 'x-sveltekit-action': 'true' }
	});
	expect(enhanced.status()).toBe(403);
	expect(await enhanced.json()).toMatchObject({ type: 'error', error: { message: expect.stringContaining('somente leitura') } });
	expect(await patientCount(DOCTOR_A.email)).toBe(before);
	expect(await (await doctorA.get(encounterA)).text()).toContain('Consulta fictícia');

	// Each page opened is on record, and shows on the user's page
	const log = await db()`select path from admin_access_events where user_id = ${idA} order by at`;
	expect(log.map((r) => r.path)).toEqual(expect.arrayContaining(['/pacientes', patientA, encounterA]));
	html = await (await admin.get(`/usuarios/${idA}`)).text();
	expect(html).toContain(encounterA);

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
	await db()`insert into users (name, email) values ('Dra. Desativada', ${email})`;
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
