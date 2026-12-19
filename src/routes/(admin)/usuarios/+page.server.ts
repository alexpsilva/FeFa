import { getDb } from '#lib/server/config.ts';
import { listUsers } from '#lib/server/users.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({ users: await listUsers(getDb()) });
