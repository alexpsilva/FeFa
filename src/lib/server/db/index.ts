import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Db = PostgresJsDatabase<typeof schema>;

/** Opens a connection pool. The app keeps one; tests open their own against the test database. */
export function connect(url: string, options: { max?: number } = {}): { db: Db; close: () => Promise<void> } {
	const client = postgres(url, {
		max: options.max ?? 10,
		onnotice: () => {},
		// Neon's pooled address (pgbouncer, transaction mode) does not keep prepared statements
		prepare: !/-pooler\./.test(url)
	});
	return { db: drizzle(client, { schema }), close: () => client.end() };
}

export { schema };
