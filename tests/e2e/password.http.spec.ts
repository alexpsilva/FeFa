// Password sign-in end to end, over plain HTTP against the production build: an admin generates
// the one-time link, the user sets a password through it and signs in with it, as in production.
import type { APIRequestContext, PlaywrightWorkerArgs } from '@playwright/test';
import { ADMIN, DOCTOR_A, uniqueEmail, uniqueName } from './fixtures';
import { db, expect, test, userId } from './session';

const PASSWORD = 'frase de teste bem comprida';

/** A browser-like HTTP client with no session at all. */
async function anonymous(playwright: PlaywrightWorkerArgs['playwright'], baseURL: string): Promise<APIRequestContext> {
	return playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, accept: 'text/html' } });
}

async function newDoctor() {
	const email = uniqueEmail('senha');
	const [row] = await db()`insert into users (name, email, crm_number, crm_uf, office_address) values (${uniqueName('Dra.')}, ${email}, '123456', 'RJ', 'Rua do Consultório Fictício, 10, Rio de Janeiro - RJ') returning id, name`;
	return { id: row.id as string, name: row.name as string, email };
}

async function generateLink(admin: APIRequestContext, id: string): Promise<string> {
	const response = await admin.post(`/usuarios/${id}?/passwordLink`, { form: {} });
	expect(response.status()).toBe(200);
	const match = /\/definir-senha\/([A-Za-z0-9_-]{43})/.exec(await response.text());
	expect(match, 'the page shows the new link').not.toBeNull();
	return `/definir-senha/${match![1]}`;
}

const signInWithPassword = (client: APIRequestContext, email: string, password: string) =>
	client.post('/login?/senha', { form: { email, password, next: '/' }, maxRedirects: 0 });

test('an admin generates a link, the doctor sets a password with it and signs in with that password', async ({ signIn, playwright, baseURL }) => {
	const admin = await signIn(ADMIN.email);
	const doctor = await newDoctor();
	const link = await generateLink(admin, doctor.id);
	expect(await db()`select token_hash from password_links where user_id = ${doctor.id}`).toHaveLength(1);

	const visitor = await anonymous(playwright, baseURL!);
	try {
		const page = await visitor.get(link);
		expect(page.status()).toBe(200);
		expect(page.headers()['cache-control']).toBe('no-store');
		expect(await page.text()).toContain(doctor.email);

		const short = await visitor.post(link, { form: { password: 'curta', confirmation: 'curta' } });
		expect(short.status()).toBe(400);
		expect(await short.text()).toContain('pelo menos 12 caracteres');

		const saved = await visitor.post(link, { form: { password: PASSWORD, confirmation: PASSWORD }, maxRedirects: 0 });
		expect(saved.status()).toBe(303);
		expect(saved.headers().location).toBe('/login');
		expect((await visitor.get(link)).status()).toBe(410);

		const wrong = await signInWithPassword(visitor, doctor.email, 'senha errada comprida');
		expect(wrong.status()).toBe(401);
		expect(await wrong.text()).toContain('E-mail ou senha incorretos.');

		const ok = await signInWithPassword(visitor, doctor.email.toUpperCase(), PASSWORD);
		expect(ok.status()).toBe(303);
		expect((await visitor.get('/')).url()).toMatch(/\/pacientes$/);

		const history = await admin.get(`/usuarios/${doctor.id}`);
		expect(await history.text()).toContain('Senha definida pelo link');
	} finally {
		await visitor.dispose();
	}
});

test('an unknown email and an account without a password get the same answer as a wrong password', async ({ playwright, baseURL }) => {
	const visitor = await anonymous(playwright, baseURL!);
	try {
		for (const email of ['ninguem.aqui@exemplo.com', DOCTOR_A.email]) {
			const response = await signInWithPassword(visitor, email, PASSWORD);
			expect(response.status(), email).toBe(401);
			expect(await response.text()).toContain('E-mail ou senha incorretos.');
		}
	} finally {
		await visitor.dispose();
	}
});

test('after 5 wrong passwords the email is refused for 15 minutes, even with the right password', async ({ signIn, playwright, baseURL }) => {
	const admin = await signIn(ADMIN.email);
	const doctor = await newDoctor();
	const link = await generateLink(admin, doctor.id);
	const visitor = await anonymous(playwright, baseURL!);
	try {
		await visitor.post(link, { form: { password: PASSWORD, confirmation: PASSWORD }, maxRedirects: 0 });
		for (let i = 0; i < 5; i++) expect((await signInWithPassword(visitor, doctor.email, `errada numero ${i}`)).status()).toBe(401);
		const blocked = await signInWithPassword(visitor, doctor.email, PASSWORD);
		expect(blocked.status()).toBe(429);
		expect(await blocked.text()).toContain('Muitas tentativas com senha errada');
	} finally {
		await visitor.dispose();
	}
});

test('only an admin generates links: never for another admin, and a doctor cannot at all', async ({ signIn }) => {
	const admin = await signIn(ADMIN.email);
	const [other] = await db()`insert into users (name, email, role) values ('Outro Admin', ${uniqueEmail('admin')}, 'admin') returning id`;
	const refused = await admin.post(`/usuarios/${other.id}?/passwordLink`, { form: {} });
	expect(refused.status()).toBe(403);

	const doctor = await signIn(DOCTOR_A.email);
	const target = await newDoctor();
	expect((await doctor.post(`/usuarios/${target.id}?/passwordLink`, { form: {} })).status()).toBe(404);
	expect(await db()`select 1 from password_links where user_id in (${other.id}, ${target.id})`).toHaveLength(0);

	// The admin's own account may get one
	await generateLink(admin, await userId(ADMIN.email));
});
