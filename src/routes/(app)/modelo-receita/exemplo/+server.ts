import { error } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { samplePdf } from '#lib/server/prescriptionExport.ts';
import { todayInBrazil } from '#lib/format.ts';
import type { RequestHandler } from './$types';

// "Ver exemplo": the current template with a fictional prescription. Nothing is saved.
export const GET: RequestHandler = async ({ locals }) => {
	const pdf = await samplePdf(getDb(), locals.doctorId!, todayInBrazil());
	if (!pdf) error(404, 'Cadastre seu modelo de receita primeiro.');
	return new Response(pdf.bytes as Uint8Array<ArrayBuffer>, {
		headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="receita-exemplo.pdf"' }
	});
};
