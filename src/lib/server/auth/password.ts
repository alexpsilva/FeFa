// Password hashing. argon2id with the OWASP minimum settings (19 MiB, 2 passes, 1 lane): about
// 15 ms per check on a server, slow enough to make guessing from a stolen hash expensive.
import { hash, verify } from '@node-rs/argon2';

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

// 2 is Algorithm.Argon2id; the library exports it as a const enum, which isolated modules cannot import
const OPTIONS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
	return hash(password, OPTIONS);
}

/** True only when the password matches the stored hash. Never throws on a malformed hash. */
export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
	try {
		return await verify(storedHash, password);
	} catch {
		return false;
	}
}

// A real hash of a random value, so a sign-in for an email with no password takes as long as one
// with a wrong password and the answer time does not tell which emails exist.
let dummyHash: Promise<string> | undefined;
export async function spendVerifyTime(password: string): Promise<void> {
	dummyHash ??= hashPassword(crypto.randomUUID());
	await verifyPassword(await dummyHash, password);
}

/** The reason a new password is not accepted, in Portuguese, or null when it is fine. */
export function passwordProblem(password: string, confirmation: string): string | null {
	const length = [...password].length;
	if (length < PASSWORD_MIN) return `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`;
	if (length > PASSWORD_MAX) return `A senha pode ter no máximo ${PASSWORD_MAX} caracteres.`;
	if (password !== confirmation) return 'As duas senhas não são iguais.';
	return null;
}
