#!/usr/bin/env node
// Applies the SQL migrations in drizzle/ to the database. Prefers a direct (unpooled) address
// when one is set, as Neon's Vercel integration does, because migrations need a session.
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import path from 'node:path';

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
	console.error('DATABASE_URL is not set.');
	process.exit(1);
}

const client = postgres(url, { max: 1, onnotice: () => {} });
await migrate(drizzle(client), { migrationsFolder: path.resolve(import.meta.dirname, '../drizzle') });
await client.end();
console.log('Migrations applied.');
