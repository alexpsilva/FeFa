// The admin screens in a browser, on a laptop-sized screen and on a phone-sized screen.
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, DOCTOR_A, uniqueEmail, uniqueName } from './fixtures';
import { sessionCookies } from './session';

async function signIn(page: Page, email: string) {
	await page.context().addCookies(await sessionCookies(email, test.info().project.use.baseURL!));
}

async function expectNoSidewaysScroll(page: Page) {
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
	expect(overflow).toBeLessThanOrEqual(0);
}

test('an admin adds a doctor and changes their access', async ({ page }) => {
	await signIn(page, ADMIN.email);
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Usuários', exact: true })).toBeVisible();
	await expectNoSidewaysScroll(page);

	const name = uniqueName('Dra.');
	await page.getByRole('link', { name: '+ Novo usuário' }).click();
	await page.getByLabel('Nome').fill(name);
	await page.getByLabel('E-mail', { exact: true }).fill(uniqueEmail());
	await page.getByRole('button', { name: 'Cadastrar usuário' }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
	await expect(page.getByRole('status')).toContainText('Usuário cadastrado.');
	await expectNoSidewaysScroll(page);

	await page.locator('summary', { hasText: 'Desativar acesso' }).click();
	await page.getByRole('button', { name: 'Confirmar desativação' }).click();
	await expect(page.getByTestId('user-status')).toHaveText('Desativado');
	await expect(page.getByTestId('user-history')).toContainText('Acesso desativado');

	await page.getByRole('button', { name: 'Reativar acesso' }).click();
	await expect(page.getByTestId('user-status')).toHaveText('Ativo');
});

test('"Ver como" shows the doctor’s own FeFa, read-only', async ({ page, isMobile }) => {
	// The doctor has a patient
	await signIn(page, DOCTOR_A.email);
	const patient = uniqueName('Visto');
	await page.goto('/pacientes/novo');
	await page.getByLabel('Nome').fill(patient);
	await page.getByRole('button', { name: 'Cadastrar paciente' }).click();
	await expect(page.getByRole('heading', { name: patient })).toBeVisible();
	await page.context().clearCookies();

	await signIn(page, ADMIN.email);
	await page.goto('/usuarios');
	await page.getByRole('link', { name: new RegExp(DOCTOR_A.name) }).click();
	await page.getByRole('button', { name: `Ver como ${DOCTOR_A.name}` }).click();
	await expect(page.getByTestId('view-as-screen')).toBeVisible();

	const frame = page.frameLocator('iframe');
	await expect(frame.getByTestId('view-as-banner')).toContainText(DOCTOR_A.name);
	await expect(frame.getByRole('heading', { name: 'Pacientes' })).toBeVisible();
	await expect(frame.getByText(patient)).toBeVisible();
	if (isMobile) {
		// On a phone the doctor's FeFa takes the screen, with a way back
		await expect(page.getByRole('link', { name: 'Voltar ao cadastro' }).first()).toBeVisible();
		await expect(page.getByRole('button', { name: 'Sair do modo Ver como' })).toBeHidden();
	} else {
		await expect(page.getByRole('button', { name: 'Sair do modo Ver como' })).toBeVisible();
	}
	await expectNoSidewaysScroll(page);

	// Saving is refused by the server
	await frame.getByRole('link', { name: '+ Novo paciente' }).click();
	await frame.getByLabel('Nome').fill(uniqueName('Proibido'));
	await frame.getByRole('button', { name: 'Cadastrar paciente' }).click();
	// An expected refusal: a red message on the same page, not the error page
	await expect(frame.getByRole('alert')).toContainText('somente leitura');
	await expect(frame.getByRole('heading', { name: 'Novo paciente' })).toBeVisible();
	await expect(frame.getByText('Algo deu errado')).toHaveCount(0);

	// From an error page inside the frame, "Voltar ao início" stays in the doctor's FeFa
	await frame.locator('body').evaluate(() => {
		const a = document.createElement('a');
		a.href = '/pacientes/00000000-0000-4000-8000-000000000000';
		a.textContent = 'paciente que não existe';
		document.querySelector("main")!.prepend(a);
	});
	await frame.getByText('paciente que não existe').click();
	await expect(frame.getByText('Não encontramos esta página.')).toBeVisible();
	await frame.getByRole('link', { name: 'Voltar ao início' }).click();
	await expect(frame.getByRole('heading', { name: 'Pacientes' })).toBeVisible();
	await expect(page.getByTestId('view-as-screen')).toBeVisible();

	// A page that is not the doctor's opens in the whole window, never nested in the frame
	await frame.locator('body').evaluate(() => {
		const a = document.createElement('a');
		a.href = '/usuarios';
		a.textContent = 'ir para usuários';
		document.querySelector("main")!.prepend(a);
	});
	await frame.getByText('ir para usuários').click();
	await expect(page).toHaveURL(/\/usuarios$/);
	await expect(page.getByRole('heading', { name: 'Usuários', exact: true })).toBeVisible();
	await expect(page.locator('iframe')).toHaveCount(0);
});

test('"Entrar como" on a test doctor works like the doctor’s own FeFa, then "Excluir agora" removes it', async ({ page }) => {
	await signIn(page, ADMIN.email);
	await page.goto('/usuarios');
	const name = uniqueName('Dra. Teste');
	await page.getByLabel('Nome do médico de teste').fill(name);
	await page.getByRole('button', { name: 'Criar médico de teste' }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
	await expectNoSidewaysScroll(page);
	// A new test doctor is in setup: start its practice to use "Entrar como"
	await page.locator('summary', { hasText: 'Iniciar consultório' }).click();
	await page.getByRole('button', { name: 'Confirmar: iniciar o consultório' }).click();
	await expect(page.getByRole('status')).toContainText('Consultório iniciado.');

	await page.getByRole('button', { name: `Entrar como ${name}` }).click();
	const frame = page.frameLocator('iframe');
	await expect(frame.getByTestId('view-as-banner')).toContainText('as gravações valem');
	// First the professional data, as for any doctor
	await expect(frame.getByRole('heading', { name: 'Antes de começar' })).toBeVisible();
	await frame.getByLabel('Número do CRM').fill('123456');
	await frame.getByLabel('Estado do CRM').selectOption('RJ');
	await frame.getByLabel('Endereço do consultório').fill('Rua do Consultório Fictício, 10, Rio de Janeiro - RJ');
	await frame.getByRole('button', { name: 'Salvar e começar' }).click();
	await expect(frame.getByRole('status')).toContainText('Dados salvos.');
	await frame.getByRole('link', { name: '+ Novo paciente' }).click();
	const patient = uniqueName('Paciente de teste');
	await frame.getByLabel('Nome').fill(patient);
	await frame.getByRole('button', { name: 'Cadastrar paciente' }).click();
	await expect(frame.getByRole('heading', { name: patient })).toBeVisible();
	await expect(frame.getByRole('status')).toContainText('Paciente cadastrado.');
	await expectNoSidewaysScroll(page);

	await page.goto('/usuarios');
	await page.getByRole('link', { name: new RegExp(name) }).click();
	await page.locator('summary', { hasText: 'Excluir agora' }).click();
	await page.getByRole('button', { name: 'Confirmar exclusão definitiva' }).click();
	await expect(page.getByRole('status')).toContainText('excluído, com todos os dados');
	await expect(page.getByTestId('user-list')).toBeVisible();
	await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(0);
});

test('an admin checks an import file, imports it into a new doctor and starts the practice', async ({ page }) => {
	await signIn(page, ADMIN.email);
	await page.goto('/usuarios/novo');
	const name = uniqueName('Dra. Importada');
	await page.getByLabel('Nome').fill(name);
	await page.getByLabel('E-mail', { exact: true }).fill(uniqueEmail('importada'));
	await page.getByRole('button', { name: 'Cadastrar usuário' }).click();
	await expect(page.getByTestId('setup-status')).toHaveText('Em configuração');

	await page.getByRole('link', { name: 'Importar dados' }).click();
	await expect(page.getByRole('heading', { name: 'Importar dados de consultório' })).toBeVisible();
	await expectNoSidewaysScroll(page);
	const patient = uniqueName('Paciente Importada');
	await page.getByLabel(/Arquivo/).setInputFiles([
		{ name: 'pacientes.csv', mimeType: 'text/csv', buffer: Buffer.from(`codigo;nome\n1;${patient}\n`) },
		{ name: 'consultas.csv', mimeType: 'text/csv', buffer: Buffer.from('codigo_paciente;data;texto\n1;10/02/2024;Consulta antiga\n') }
	]);
	await page.getByRole('button', { name: 'Conferir' }).click();
	await expect(page.getByTestId('import-preview')).toContainText('pacientes');
	await expectNoSidewaysScroll(page);
	// The files stay chosen, so "Importar" sends the ones that were checked
	await page.getByTestId('import-commit').click();
	await expect(page.getByRole('status')).toContainText('Importação concluída: 1 paciente,');

	await page.locator('summary', { hasText: 'Iniciar consultório' }).click();
	await page.getByRole('button', { name: 'Confirmar: iniciar o consultório' }).click();
	await expect(page.getByRole('status')).toContainText('Consultório iniciado.');
	await expect(page.getByTestId('setup-status')).toHaveCount(0);
});
