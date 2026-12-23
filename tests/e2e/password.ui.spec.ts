// Setting a password through the link and signing in with it, in a browser, on a laptop-sized
// screen and on a phone-sized screen.
import { expect, test } from '@playwright/test';
import { uniqueEmail, uniqueName } from './fixtures';
import { db } from './session';

test('a doctor sets a password from the link and signs in with email and password', async ({ page }) => {
	const email = uniqueEmail('navegador');
	const name = uniqueName('Dra.');
	// A doctor with no patients yet
	const [doctor] = await db()`insert into users (name, email, crm_number, crm_uf, office_address) values (${name}, ${email}, '123456', 'RJ', 'Rua do Consultório Fictício, 10, Rio de Janeiro - RJ') returning id`;
	const [admin] = await db()`select id from users where role = 'admin' limit 1`;
	// The link exactly as createPasswordLink stores it: only the hash of the token
	const token = 'A'.repeat(21) + Math.random().toString(36).slice(2, 12).padEnd(22, 'b');
	const { createHash } = await import('node:crypto');
	await db()`
		insert into password_links (user_id, token_hash, created_by, expires_at)
		values (${doctor.id}, ${createHash('sha256').update(token).digest('base64url')}, ${admin.id}, now() + interval '1 hour')`;

	await page.goto(`/definir-senha/${token}`);
	await expect(page.getByRole('heading', { name: 'Definir a sua senha' })).toBeVisible();
	await page.getByLabel('Nova senha', { exact: true }).fill('frase comprida do navegador');
	await page.getByLabel('Repita a nova senha').fill('frase comprida do navegador');
	await page.getByRole('button', { name: 'Salvar senha' }).click();

	await expect(page).toHaveURL(/\/login$/);
	await expect(page.getByRole('status')).toContainText('Senha definida.');
	await page.getByLabel('E-mail', { exact: true }).fill(email);
	await page.getByLabel('Senha', { exact: true }).fill('frase comprida do navegador');
	await page.getByRole('button', { name: 'Entrar' }).click();
	await expect(page).toHaveURL(/\/pacientes$/);
	await expect(page.getByRole('heading', { name: 'Pacientes', exact: true })).toBeVisible();
});
