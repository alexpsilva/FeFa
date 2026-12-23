import { error, fail, redirect } from '@sveltejs/kit';
import { isProfileComplete, type DoctorProfile } from '#lib/doctorProfile.ts';
import { formatPhone } from '#lib/format.ts';
import { getDb } from '#lib/server/config.ts';
import { createPasswordLink, mayGetPasswordLink, PASSWORD_LINK_HOURS } from '#lib/server/auth/password-links.ts';
import { setViewAs } from '#lib/server/auth/session.ts';
import { setFlash } from '#lib/server/flash.ts';
import { parseUserForm, userFormValues } from '#lib/server/forms.ts';
import { isUuid } from '#lib/server/records.ts';
import { listImports } from '#lib/server/dataImport.ts';
import { deleteTestDoctor, getUser, setDoctorActive, startPractice, updateDoctor, userHistory } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

type Change = { at: Date; actorName: string; text: string };

const PROFILE_FIELDS: { key: keyof DoctorProfile; label: string; show: (v: string) => string }[] = [
	{ key: 'crmNumber', label: 'número do CRM', show: (v) => v },
	{ key: 'crmUf', label: 'estado do CRM', show: (v) => v },
	{ key: 'officeAddress', label: 'endereço do consultório', show: (v) => `“${v}”` },
	{ key: 'phone', label: 'telefone', show: formatPhone }
];

/** Turns the account's audit events into readable lines, newest first. */
function describeHistory(
	current: { name: string; email: string | null } & DoctorProfile,
	events: Awaited<ReturnType<typeof userHistory>>
): Change[] {
	let after = { name: current.name, email: current.email ?? '' };
	let profileAfter: DoctorProfile = {
		crmNumber: current.crmNumber,
		crmUf: current.crmUf,
		officeAddress: current.officeAddress,
		phone: current.phone
	};
	return events.map((e) => {
		let text: string;
		if (e.action === 'profile_update') {
			const before = (e.before ?? {}) as DoctorProfile;
			if (!isProfileComplete(before)) text = 'Dados profissionais preenchidos';
			else {
				const parts = PROFILE_FIELDS.filter((f) => (before[f.key] ?? null) !== (profileAfter[f.key] ?? null)).map((f) => {
					const from = before[f.key];
					const to = profileAfter[f.key];
					if (!from) return `${f.label} incluído: ${f.show(to!)}`;
					if (!to) return `${f.label} removido`;
					return `${f.label} de ${f.show(from)} para ${f.show(to)}`;
				});
				text = parts.length ? `Dados profissionais alterados: ${parts.join('; ')}` : 'Dados profissionais salvos';
			}
			profileAfter = { crmNumber: before.crmNumber ?? null, crmUf: before.crmUf ?? null, officeAddress: before.officeAddress ?? null, phone: before.phone ?? null };
			return { at: e.at, actorName: e.actorName, text };
		}
		if (e.action === 'create') text = current.email === null ? 'Médico de teste criado' : 'Usuário cadastrado';
		else if (e.action === 'activate') text = 'Acesso reativado';
		else if (e.action === 'deactivate') text = 'Acesso desativado';
		else if (e.action === 'password_link') text = 'Link para definir senha gerado';
		else if (e.action === 'password_set') text = 'Senha definida pelo link';
		else if (e.action === 'start') text = 'Consultório iniciado';
		else if (e.action === 'import') {
			const b = (e.before ?? {}) as { fileName?: string; patients?: number; encounters?: number; prescriptionItems?: number };
			text = `Dados importados de ${b.fileName ?? 'arquivo'}: ${b.patients ?? 0} pacientes, ${b.encounters ?? 0} consultas e alterações, ${b.prescriptionItems ?? 0} medicações`;
		}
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
	const [history, imports] = await Promise.all([userHistory(db, user.id), user.role === 'doctor' ? listImports(db, user.id) : []]);
	return {
		user,
		imports,
		history: describeHistory(user, history),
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

	/** "Iniciar consultório": the doctor may sign in from now on, and no import is possible any more. For good. */
	start: async ({ params, locals, cookies }) => {
		const user = await loadUser(params.userId);
		if (!(await startPractice(getDb(), locals.user!.id, user.id))) {
			return fail(403, { accessError: 'Só é possível iniciar o consultório de um médico em configuração.' });
		}
		setFlash(
			cookies,
			user.testExpiresAt === null
				? `Consultório iniciado. ${user.name} já pode entrar no FeFa, e não é mais possível importar dados.`
				: 'Consultório iniciado. Já dá para usar “Entrar como”, e não é mais possível importar dados.'
		);
		redirect(303, `/usuarios/${user.id}`);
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
