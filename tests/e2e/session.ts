// Sessions for the end-to-end tests. The app has no sign-in other than Google, so the tests do
// what a Google sign-in ends with: a refresh token stored in the test database and a signed
// access token, both sent as the app's cookies. Nothing here exists in the app itself.
import { test as base, type APIRequestContext } from '@playwright/test';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import postgres from 'postgres';
import { testDatabaseUrl } from '../integration/global-setup';
import { E2E_ACCESS_TOKEN_SECRET } from './fixtures';

export type Cookie = {
	name: string;
	value: string;
	domain: string;
	path: string;
	expires: number;
	httpOnly: boolean;
	secure: boolean;
	sameSite: 'Lax';
};

let sql: ReturnType<typeof postgres> | undefined;
export const db = () => (sql ??= postgres(testDatabaseUrl(), { max: 2, onnotice: () => {} }));

export async function userId(email: string): Promise<string> {
	const [row] = await db()`select id from users where email = ${email}`;
	if (!row) throw new Error(`No test user ${email}`);
	return row.id;
}

/** The cookies a successful Google sign-in would leave for this account. */
export async function sessionCookies(email: string, baseURL: string): Promise<Cookie[]> {
	return sessionCookiesForId(await userId(email), baseURL);
}

/** The same, by account id: also for accounts that can never sign in, to prove they get nothing. */
export async function sessionCookiesForId(id: string, baseURL: string): Promise<Cookie[]> {
	const refresh = randomBytes(32).toString('base64url');
	await db()`
		insert into refresh_tokens (user_id, family_id, token_hash, expires_at)
		values (${id}, ${randomUUID()}, ${createHash('sha256').update(refresh).digest('base64url')}, now() + interval '30 days')`;
	const access = await new SignJWT({})
		.setProtectedHeader({ alg: 'HS256' })
		.setSubject(id)
		.setIssuer('fefa')
		.setAudience('fefa')
		.setIssuedAt()
		.setExpirationTime('15m')
		.sign(new TextEncoder().encode(E2E_ACCESS_TOKEN_SECRET));
	const domain = new URL(baseURL).hostname;
	const cookie = (name: string, value: string): Cookie => ({
		name,
		value,
		domain,
		path: '/',
		expires: Math.floor(Date.now() / 1000) + 3600,
		httpOnly: true,
		secure: false,
		sameSite: 'Lax'
	});
	return [cookie('fefa_access', access), cookie('fefa_refresh', refresh)];
}

/** Adds `signIn(email)`, which returns an HTTP client signed in as that account. */
export const test = base.extend<{ signIn: (email: string) => Promise<APIRequestContext> }>({
	signIn: async ({ playwright, baseURL }, use) => {
		const contexts: APIRequestContext[] = [];
		await use(async (email) => {
			const context = await playwright.request.newContext({
				baseURL,
				extraHTTPHeaders: { origin: baseURL!, accept: 'text/html' },
				storageState: { cookies: await sessionCookies(email, baseURL!), origins: [] }
			});
			contexts.push(context);
			return context;
		});
		for (const c of contexts) await c.dispose();
	}
});

export { expect } from '@playwright/test';
