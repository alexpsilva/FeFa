import { error, fail, redirect } from '@sveltejs/kit';
import { MAX_IMPORT_BYTES } from '#lib/dataImport.ts';
import { getDb } from '#lib/server/config.ts';
import { commitImport, isImportRefusal, listImports, previewImport } from '#lib/server/dataImport.ts';
import { setFlash } from '#lib/server/flash.ts';
import type { UploadedFile } from '#lib/server/import/read.ts';
import { isUuid } from '#lib/server/records.ts';
import { getUser } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

async function loadDoctor(id: string) {
	if (!isUuid(id)) error(404, 'Usuário não encontrado.');
	const user = await getUser(getDb(), id);
	if (!user || user.role !== 'doctor') error(404, 'Usuário não encontrado.');
	return user;
}

/** The files sent with the form. Size is checked here too, before anything is read. */
async function filesOf(form: FormData): Promise<UploadedFile[] | null> {
	const entries = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
	if (entries.reduce((s, f) => s + f.size, 0) > MAX_IMPORT_BYTES) return null;
	return Promise.all(entries.slice(0, 3).map(async (f) => ({ name: f.name.slice(0, 200), bytes: new Uint8Array(await f.arrayBuffer()) })));
}

const TOO_BIG = 'Os arquivos passam de 4 MB. Divida os pacientes em mais de um arquivo e importe um de cada vez.';

export const load: PageServerLoad = async ({ params }) => {
	const user = await loadDoctor(params.userId);
	return { user, imports: await listImports(getDb(), user.id) };
};

export const actions: Actions = {
	/** Reads and checks the files. Nothing is written. */
	preview: async ({ request, params }) => {
		const user = await loadDoctor(params.userId);
		const files = await filesOf(await request.formData());
		if (!files) return fail(413, { fileError: TOO_BIG });
		if (files.length === 0) return fail(400, { fileError: 'Escolha o arquivo a importar.' });
		const preview = await previewImport(getDb(), user.id, files);
		if (isImportRefusal(preview)) return fail(403, { fileError: preview.refused });
		return { preview };
	},

	/** Imports for good: the same files again, checked again, then written in one transaction. */
	commit: async ({ request, params, locals, cookies }) => {
		const user = await loadDoctor(params.userId);
		const form = await request.formData();
		const expected = String(form.get('sha256') ?? '');
		const files = await filesOf(form);
		if (!files) return fail(413, { fileError: TOO_BIG });
		if (files.length === 0 || !/^[0-9a-f]{64}$/.test(expected)) {
			return fail(400, { fileError: 'Escolha o arquivo e confira antes de importar.' });
		}
		const result = await commitImport(getDb(), locals.user!.id, user.id, files, expected);
		if ('changed' in result) {
			return fail(409, { fileError: 'O arquivo não é o mesmo que foi conferido. Confira de novo antes de importar.' });
		}
		if (isImportRefusal(result)) return fail(403, { fileError: result.refused });
		if ('preview' in result) return fail(422, { preview: result.preview });
		const b = result.batch;
		const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
		setFlash(
			cookies,
			`Importação concluída: ${n(b.patients, 'paciente', 'pacientes')}, ${n(b.encounters, 'consulta ou alteração de prescrição', 'consultas e alterações de prescrição')}, ${n(b.prescriptionItems, 'medicação', 'medicações')}.`
		);
		redirect(303, `/usuarios/${user.id}`);
	}
};
