// Prepares the integration test database: wipes it and applies every migration, so the tests
// always run against the real schema. It refuses to touch a database that is not meant for tests.
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import path from 'node:path';
import { loadEnv } from 'vite';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
	export interface ProvidedContext {
		databaseUrl: string;
	}
}

export function testDatabaseUrl() {
	const env = { ...loadEnv('test', process.cwd(), ''), ...process.env };
	const url = env.TEST_DATABASE_URL ?? 'postgres://fefa@localhost:5432/fefa_test';
	const name = new URL(url).pathname.replace(/^\//, '');
	if (!/test/i.test(name)) {
		throw new Error(`TEST_DATABASE_URL must point to a test database (its name must contain "test"), got "${name}".`);
	}
	return url;
}

export async function resetDatabase(url: string) {
	const client = postgres(url, { max: 1, onnotice: () => {} });
	try {
		await client.unsafe('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
		await migrate(drizzle(client), { migrationsFolder: path.resolve(import.meta.dirname, '../../drizzle') });
	} finally {
		await client.end();
	}
}

export default async function setup(project: TestProject) {
	const url = testDatabaseUrl();
	await resetDatabase(url);
	project.provide('databaseUrl', url);
}
