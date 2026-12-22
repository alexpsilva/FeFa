import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { createPasswordLink, mayGetPasswordLink, PASSWORD_LINK_HOURS } from '#lib/server/auth/password-links.ts';
import { setViewAs } from '#lib/server/auth/session.ts';
import { setFlash } from '#lib/server/flash.ts';
import { parseUserForm, userFormValues } from '#lib/server/forms.ts';
import { isUuid } from '#lib/server/records.ts';
import { adminAccessLog, deleteTestDoctor, getUser, setDoctorActive, updateDoctor, userHistory } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

type Change = { at: Date; actorName: string; text: string };

/** Turns the account's audit events into readable lines, newest first. */
function describeHistory(
	current: { name: string; email: string | null },
	events: Awaited<ReturnType<typeof userHistory>>
): Change[] {
	let after = { name: current.name, email: current.email ?? '' };
	return events.map((e) => {
		let text: string;
		if (e.action === 'create') text = current.email === null ? 'Médico de teste criado' : 'Usuário cadastrado';
		else if (e.action === 'activate') text = 'Acesso reativado';
		else if (e.action === 'deactivate') text = 'Acesso desativado';
		else if (e.action === 'password_link') text = 'Link para definir senha gerado';
		else if (e.action === 'password_set') text = 'Senha definida pelo link';
		else if (e.action === 'update' && e.before) {
			const before = e.before as { name: string; email: string };
			const parts = [];
			if (before.name !== after.name) parts.push(`nome de “${before.name}” para “${after.name}”`);
			if (before.email !== after.email) parts.push(`e-mail de ${before.email} para ${after.email}`);
			text = parts.length ? `Alterado: ${parts.join('; ')}` : 'Cadastro salvo sem mudanças';
			after = before;
		} else text = 'Alteração';
		return { at: e.at, actorName: e.actorName, text };
	});
}

async function loadUser(id: string) {
	if (!isUuid(id)) error(404, 'Usuário não encontrado.');
	const user = await getUser(getDb(), id);
	if (!user) error(404, 'Usuário não encontrado.');
	return user;
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const user = await loadUser(params.userId);
	const db = getDb();
	const [history, accessLog] = await Promise.all([userHistory(db, user.id), adminAccessLog(db, user.id)]);
	return {
		user,
		history: describeHistory(user, history),
		accessLog,
		canGetPasswordLink: mayGetPasswordLink(locals.user!.id, user),
		isSelf: user.id === locals.user!.id,
		passwordLinkHours: PASSWORD_LINK_HOURS
	};
};

const EMAIL_TAKEN = 'Já existe um usuário com este e-mail.';
const ADMIN_LOCKED = 'Contas de admin só podem ser alteradas direto no banco de dados.';

export const actions: Actions = {
	save: async ({ request, params, locals, cookies }) => {
		const user = await loadUser(params.userId);
		const form = await request.formData();
		const values = userFormValues(form);
		if (user.role !== 'doctor') return fail(403, { values, errors: { name: ADMIN_LOCKED } });
		const parsed = parseUserForm(form);
		if (!parsed.ok) return fail(400, { values, errors: parsed.errors });
		const result = await updateDoctor(getDb(), locals.user!.id, user.id, parsed.data);
		if (!result) error(404, 'Usuário não encontrado.');
		if ('emailTaken' in result) return fail(409, { values, errors: { email: EMAIL_TAKEN } });
		setFlash(cookies, 'Cadastro salvo.');
		redirect(303, `/usuarios/${user.id}`);
	},

	deactivate: async ({ params, locals, cookies }) => {
		const user = await loadUser(params.userId);
		if (!(await setDoctorActive(getDb(), locals.user!.id, user.id, false))) return fail(403, { accessError: ADMIN_LOCKED });
		setFlash(cookies, 'Acesso desativado. O usuário saiu do FeFa e não consegue mais entrar.');
		redirect(303, `/usuarios/${user.id}`);
	},

	activate: async ({ params, locals, cookies }) => {
		const user = await loadUser(params.userId);
		if (!(await setDoctorActive(getDb(), locals.user!.id, user.id, true))) return fail(403, { accessError: ADMIN_LOCKED });
		setFlash(cookies, 'Acesso reativado.');
		redirect(303, `/usuarios/${user.id}`);
	},

	/** A one-time link for the user to set or reset their password. Shown once, never stored. */
	passwordLink: async ({ params, locals, url }) => {
		const user = await loadUser(params.userId);
		const link = await createPasswordLink(getDb(), locals.user!.id, user.id);
		if (!link) {
			return fail(403, { accessError: 'Só é possível gerar link de senha para um médico ativo ou para a sua própria conta.' });
		}
		return { passwordLink: `${url.origin}/definir-senha/${link.token}`, passwordLinkExpiresAt: link.expiresAt };
	},

	viewAs: async ({ params, cookies }) => {
		const user = await loadUser(params.userId);
		if (user.role !== 'doctor') return fail(403, { accessError: 'Só é possível ver como um médico.' });
		setViewAs(cookies, user.id);
		redirect(303, `/usuarios/${user.id}/ver-como`);
	},

	deleteTest: async ({ params, cookies }) => {
		const user = await loadUser(params.userId);
		if (user.testExpiresAt === null || !(await deleteTestDoctor(getDb(), user.id))) {
			return fail(403, { accessError: 'Só médicos de teste podem ser excluídos.' });
		}
		setFlash(cookies, `Médico de teste “${user.name}” excluído, com todos os dados.`);
		redirect(303, '/usuarios');
	}
};
