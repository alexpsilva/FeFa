// The real interface in a browser. Runs on a laptop-sized screen and on a phone-sized screen.
import { expect, test, type Page } from '@playwright/test';
import { whitePng } from '../support/png';
import { DOCTOR_A, uniqueEmail, uniqueName } from './fixtures';
import { db, sessionCookies } from './session';

/** Starts with the cookies a Google sign-in leaves (the app has no other sign-in). */
async function signIn(page: Page) {
	await page.context().addCookies(await sessionCookies(DOCTOR_A.email, test.info().project.use.baseURL!));
	await page.goto('/pacientes');
	await expect(page.getByRole('heading', { name: 'Pacientes' })).toBeVisible();
}

async function expectNoSidewaysScroll(page: Page) {
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
	expect(overflow).toBeLessThanOrEqual(0);
}

test('a doctor registers a patient and their consultations', async ({ page }) => {
	await signIn(page);
	await expectNoSidewaysScroll(page);
	const name = uniqueName();

	await page.getByRole('link', { name: '+ Novo paciente' }).click();
	await page.getByLabel('Nome').fill(name);
	await page.getByLabel('Data de nascimento').fill('1990-07-21');
	await page.getByLabel('Telefone 1', { exact: true }).fill('21987654321');
	await page.getByRole('button', { name: '+ Adicionar telefone' }).click();
	await page.getByLabel('Telefone 2', { exact: true }).fill('2125550000');
	await page.getByLabel('Endereço').fill('Rua Fictícia, 100');
	await expectNoSidewaysScroll(page);
	await page.getByRole('button', { name: 'Cadastrar paciente' }).click();

	await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
	await expect(page.getByRole('status')).toContainText('Paciente cadastrado.');
	await expect(page.getByRole('link', { name: '(21) 98765-4321' })).toHaveAttribute('href', 'tel:21987654321');
	await expectNoSidewaysScroll(page);

	// Edit the patient's details
	await page.getByRole('link', { name: 'Editar dados' }).click();
	await page.getByLabel('Nome').fill(`${name} Editado`);
	await page.getByRole('button', { name: 'Salvar alterações' }).click();
	await expect(page.getByRole('heading', { level: 1, name: `${name} Editado` })).toBeVisible();

	// Two consultations, newest first
	for (const [day, text] of [['2026-03-10', 'Primeira consulta fictícia.'], ['2026-04-15', 'Retorno fictício.']]) {
		await page.getByRole('link', { name: '+ Nova consulta' }).click();
		await page.getByLabel('Data da consulta').fill(day);
		await page.getByLabel('Conteúdo da consulta').fill(text);
		await page.getByRole('button', { name: 'Salvar consulta' }).click();
		await expect(page.getByRole('status')).toContainText('Consulta registrada.');
	}
	const list = page.getByTestId('encounter-list');
	await expect(list.getByRole('listitem')).toHaveCount(2);
	await expect(list.getByRole('listitem').first()).toContainText('Retorno fictício.');
	await page.getByRole('link', { name: 'Mais antigas primeiro' }).click();
	await expect(list.getByRole('listitem').first()).toContainText('Primeira consulta fictícia.');

	// Edit a consultation and see the earlier version in its history
	await page.getByRole('link', { name: 'Editar consulta de 10/03/2026' }).click();
	await page.getByLabel('Conteúdo da consulta').fill('Primeira consulta revisada.');
	await page.getByRole('button', { name: 'Salvar alterações' }).click();
	await expect(page.getByText('Primeira consulta revisada.')).toBeVisible();
	await page.getByRole('link', { name: 'Editar consulta de 10/03/2026' }).click();
	const history = page.getByTestId('change-history');
	await expect(history).toContainText('Alterada');
	await history.getByText('Ver versão anterior').click();
	await expect(history).toContainText('Primeira consulta fictícia.');
	await expectNoSidewaysScroll(page);

	// Find the patient from the list
	await page.getByRole('link', { name: 'FeFa' }).click();
	await page.getByLabel('Buscar paciente').fill(name.split(' ')[1]);
	await page.getByRole('button', { name: 'Buscar' }).click();
	await expect(page.getByTestId('patient-list')).toContainText(`${name} Editado`);
	await expect(page.getByTestId('patient-list')).toContainText('Última consulta 15/04/2026');
});

test('leaving a form with unsaved text asks first', async ({ page }) => {
	await signIn(page);
	await page.getByRole('link', { name: '+ Novo paciente' }).click();
	await page.getByLabel('Nome').fill('Rascunho');
	page.once('dialog', (dialog) => dialog.dismiss());
	await page.getByRole('link', { name: 'Cancelar' }).click();
	await expect(page.getByLabel('Nome')).toHaveValue('Rascunho');
});

test('a doctor starts a medication from the catalog suggestions', async ({ page }) => {
	await signIn(page);
	await page.getByRole('link', { name: '+ Novo paciente' }).click();
	await page.getByLabel('Nome').fill(uniqueName('Receita'));
	await page.getByRole('button', { name: 'Cadastrar paciente' }).click();
	await expect(page.getByTestId('current-prescription')).toContainText('Nenhum remédio em uso registrado.');

	await page.getByRole('link', { name: 'Alterar prescrição' }).click();
	await page.getByRole('button', { name: '+ Adicionar medicamento' }).click();
	await page.getByLabel('Medicamento', { exact: true }).fill('dipiro');
	await page.getByRole('option', { name: 'Dipirona 500 mg, comprimido' }).click();
	await expect(page.getByLabel('Medicamento', { exact: true })).toHaveValue('Dipirona 500 mg, comprimido');
	await page.getByLabel('Posologia').fill('1 comprimido se tiver dor');
	await expectNoSidewaysScroll(page);
	await page.getByRole('button', { name: 'Salvar consulta' }).click();

	await expect(page.getByRole('status')).toContainText('Consulta registrada.');
	await expect(page.getByTestId('current-prescription')).toContainText('Dipirona 500 mg, comprimido');
	await expect(page.getByTestId('prescription-changes')).toContainText('Iniciou Dipirona 500 mg, comprimido');
	await expectNoSidewaysScroll(page);
});

test('a consultation that started a medication opens for editing, and a dose change shows old and new', async ({ page }) => {
	await signIn(page);
	await page.getByRole('link', { name: '+ Novo paciente' }).click();
	await page.getByLabel('Nome').fill(uniqueName('Dose'));
	await page.getByRole('button', { name: 'Cadastrar paciente' }).click();
	await page.getByRole('link', { name: '+ Nova consulta' }).click();
	await page.getByLabel('Data da consulta').fill('2026-05-01');
	await page.getByRole('button', { name: '+ Adicionar medicamento' }).click();
	await page.getByLabel('Medicamento', { exact: true }).fill('Remédio Fictício');
	await page.getByLabel('Posologia').fill('1x semana');
	await page.getByLabel('Receitado por outro médico (o paciente já tomava)').check();
	await page.getByRole('button', { name: 'Salvar consulta' }).click();
	await expect(page.getByRole('status')).toContainText('Consulta registrada.');

	// Opened from the list (in the page) and straight from its address (from the server)
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.getByRole('link', { name: 'Editar consulta de 01/05/2026' }).click();
	await expect(page.getByRole('heading', { name: 'Editar consulta' })).toBeVisible();
	await expect(page.getByLabel('Medicamento', { exact: true })).toHaveValue('Remédio Fictício');
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Editar consulta' })).toBeVisible();
	await page.getByRole('button', { name: '+ Adicionar medicamento' }).click();
	await expect(page.getByLabel('Medicamento', { exact: true })).toHaveCount(2);
	expect(errors).toEqual([]);

	// A later consultation changes the dose (leaving the edit page drops the empty row)
	page.on('dialog', (dialog) => dialog.accept());
	await page.getByRole('link', { name: /←/ }).click();
	await page.getByRole('link', { name: '+ Nova consulta' }).click();
	await page.getByLabel('Data da consulta').fill('2026-06-01');
	await page.getByText('Alterar dose').click();
	await page.getByTestId('current-prescription-form').getByLabel('Posologia').fill('3x semana');
	await page.getByRole('button', { name: 'Salvar consulta' }).click();
	await expect(page.getByTestId('prescription-changes').first()).toHaveText('Remédio Fictício: 1x semana → 3x semana');
});

test('messages close by themselves after 10 seconds', async ({ page }) => {
	await page.clock.install();
	await signIn(page);
	await page.getByRole('link', { name: '+ Novo paciente' }).click();
	await page.getByLabel('Nome').fill(uniqueName('Aviso'));
	await page.getByRole('button', { name: 'Cadastrar paciente' }).click();
	await expect(page.getByRole('status')).toContainText('Paciente cadastrado.');
	await page.clock.runFor(9_000);
	await expect(page.getByRole('status')).toBeVisible();
	await page.clock.runFor(1_500);
	await expect(page.getByTestId('flash')).toHaveCount(0);
});

test('a doctor marks the areas of a prescription template and downloads a prescription', async ({ page, baseURL, playwright }) => {
	// A doctor of its own, so other tests' templates never get in the way
	const email = uniqueEmail('modelo');
	await db()`insert into users (name, email) values ('Dra. Modelo Teste', ${email})`;
	await page.context().addCookies(await sessionCookies(email, baseURL!));
	await page.goto('/modelo-receita');
	await expect(page.getByRole('heading', { name: 'Modelo de receita' })).toBeVisible();

	await page.getByLabel('Imagem do receituário').setInputFiles({ name: 'modelo.png', mimeType: 'image/png', buffer: Buffer.from(whitePng(840, 1190)) });
	const preview = page.getByTestId('template-preview');
	await expect(preview.locator('img')).toBeVisible();
	const box = (await preview.boundingBox())!;
	const drag = async (x0: number, y0: number, x1: number, y1: number) => {
		await page.mouse.move(box.x + box.width * x0, box.y + box.height * y0);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1, { steps: 5 });
		await page.mouse.up();
	};
	await drag(0.1, 0.3, 0.9, 0.8);
	await expect(page.getByText('Medicamentos: marcada')).toBeVisible();
	await page.getByRole('button', { name: 'Paciente (opcional)' }).click();
	await drag(0.1, 0.15, 0.9, 0.22);
	await expect(page.getByText('Paciente: marcada')).toBeVisible();
	await expectNoSidewaysScroll(page);
	await page.getByRole('button', { name: 'Salvar modelo' }).click();
	await expect(page.getByRole('status')).toContainText('Modelo de receita salvo.');

	// A patient with one medication (sent as plain forms, like the HTTP tests), then "Baixar PDF"
	// on the current prescription
	const api = await playwright.request.newContext({
		baseURL,
		extraHTTPHeaders: { origin: baseURL!, accept: 'text/html' },
		storageState: { cookies: await sessionCookies(email, baseURL!), origins: [] }
	});
	const created = await api.post('/pacientes/novo', { form: { name: uniqueName('Receita'), phones: '' } });
	const patientUrl = new URL(created.url()).pathname;
	expect(patientUrl).toMatch(/^\/pacientes\/[0-9a-f-]{36}$/);
	const encounter = await api.post(`${patientUrl}/consultas/nova`, {
		form: { occurredOn: '2026-12-01', note: '', 'added.0.id': '', 'added.0.name': 'Remédio Fictício 10 mg', 'added.0.dosage': '1 comprimido ao dia' }
	});
	expect(new URL(encounter.url()).pathname).toBe(patientUrl);
	await api.dispose();
	await page.goto(patientUrl);
	const prescription = page.getByTestId('current-prescription');
	await expect(prescription).toContainText('Remédio Fictício 10 mg');
	await expect(prescription.getByTestId('export-prescription')).toBeVisible();
	const downloading = page.waitForEvent('download');
	await prescription.getByRole('button', { name: 'Baixar PDF' }).click();
	expect((await downloading).suggestedFilename()).toMatch(/^receita-receita-[a-z0-9-]+\.pdf$/);
	await page.reload();
	await expect(page.getByTestId('issued-prescriptions')).toContainText('prescrição atual');
	await expectNoSidewaysScroll(page);
});
