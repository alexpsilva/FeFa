import { json } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { searchMedications } from '#lib/server/prescriptions.ts';
import type { RequestHandler } from './$types';

/** Suggestions for the medication field: the shared catalog and this doctor's own medications. */
export const GET: RequestHandler = async ({ locals, url }) => {
	const query = (url.searchParams.get('busca') ?? '').slice(0, 100);
	const items = await searchMedications(getDb(), locals.doctorId!, query);
	return json({ items }, { headers: { 'Cache-Control': 'no-store' } });
};
