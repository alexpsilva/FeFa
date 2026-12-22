import { error } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { issuedPdf } from '#lib/server/prescriptionExport.ts';
import { normalizeName } from '#lib/format.ts';
import type { RequestHandler } from './$types';

// An issued prescription's PDF, exactly as it was generated. ?baixar=1 downloads it; otherwise
// the browser shows it (and the page prints it from a hidden frame).
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const row = await issuedPdf(getDb(), locals.doctorId!, params.patientId, params.issuedId);
	if (!row) error(404, 'Receita não encontrada.');
	const name = normalizeName((row.content as { patientName?: string }).patientName ?? '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
	const filename = `receita-${name || 'paciente'}-${row.prescribedOn}.pdf`;
	const disposition = url.searchParams.has('baixar') ? 'attachment' : 'inline';
	return new Response(row.pdf as Uint8Array<ArrayBuffer>, {
		headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `${disposition}; filename="${filename}"` }
	});
};
