// The real interface in a browser. Runs on a laptop-sized screen and on a phone-sized screen.
import { expect, test, type Page } from '@playwright/test';
import { DOCTOR_A, uniqueName } from './fixtures';
import { sessionCookies } from './session';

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
