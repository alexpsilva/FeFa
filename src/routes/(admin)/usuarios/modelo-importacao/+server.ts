import { buildImportTemplate } from '#lib/server/import/template.ts';
import type { RequestHandler } from './$types';

/** The Excel template for importing a practice's earlier records (admins only, like every /usuarios page). */
export const GET: RequestHandler = async () => {
	const file = await buildImportTemplate();
	return new Response(new Uint8Array(file), {
		headers: {
			'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			'content-disposition': 'attachment; filename="modelo-importacao-fefa.xlsx"'
		}
	});
};
