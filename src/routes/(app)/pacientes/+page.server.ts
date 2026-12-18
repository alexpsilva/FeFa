import { getDb } from '#lib/server/config.ts';
import { listPatients } from '#lib/server/records.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const query = url.searchParams.get('busca')?.slice(0, 100) ?? '';
	const page = Math.max(1, Number(url.searchParams.get('pagina')) || 1);
	const result = await listPatients(getDb(), locals.doctorId!, { query, page });
	return { ...result, query };
};
