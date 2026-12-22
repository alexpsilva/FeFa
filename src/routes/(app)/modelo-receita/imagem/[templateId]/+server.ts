import { error } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { templateImage } from '#lib/server/prescriptionExport.ts';
import type { RequestHandler } from './$types';

// The template image, only for the doctor it belongs to (or an admin in "Ver como" that doctor)
export const GET: RequestHandler = async ({ locals, params }) => {
	const row = await templateImage(getDb(), locals.doctorId!, params.templateId);
	if (!row) error(404, 'Imagem não encontrada.');
	return new Response(row.image as Uint8Array<ArrayBuffer>, { headers: { 'Content-Type': row.imageType } });
};
