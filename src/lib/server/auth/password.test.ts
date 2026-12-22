import { describe, expect, it } from 'vitest';
import { hashPassword, passwordProblem, spendVerifyTime, verifyPassword } from './password';

describe('password hashing', () => {
	it('stores an argon2id hash that only the same password matches', async () => {
		const stored = await hashPassword('uma senha comprida');
		expect(stored).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
		expect(stored).not.toContain('uma senha comprida');
		expect(await verifyPassword(stored, 'uma senha comprida')).toBe(true);
		expect(await verifyPassword(stored, 'uma senha comprid')).toBe(false);
	});

	it('salts every hash and refuses a malformed one without throwing', async () => {
		expect(await hashPassword('mesma senha aqui')).not.toBe(await hashPassword('mesma senha aqui'));
		expect(await verifyPassword('não é um hash', 'qualquer coisa')).toBe(false);
		await expect(spendVerifyTime('qualquer coisa')).resolves.toBeUndefined();
	});
});

describe('passwordProblem', () => {
	it('asks for 12 to 128 characters and the same password twice', () => {
		expect(passwordProblem('curta', 'curta')).toMatch(/pelo menos 12/);
		expect(passwordProblem('a'.repeat(129), 'a'.repeat(129))).toMatch(/no máximo 128/);
		expect(passwordProblem('doze caracteres', 'doze caracterez')).toMatch(/não são iguais/);
		expect(passwordProblem('doze caracteres', 'doze caracteres')).toBeNull();
		// Counted as characters, not bytes
		expect(passwordProblem('çãéíóúâêôõàü', 'çãéíóúâêôõàü')).toBeNull();
	});
});
