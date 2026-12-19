import { error, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/config.ts';
import { clearViewAs, VIEW_AS_COOKIE } from '#lib/server/auth/session.ts';
import { isUuid } from '#lib/server/records.ts';
import { adminAccessLog, getUser } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, cookies }) => {
	if (!isUuid(params.userId)) error(404, 'Usuário não encontrado.');
	const db = getDb();
	const user = await getUser(db, params.userId);
	if (!user) error(404, 'Usuário não encontrado.');
	// "Ver como" starts only from the user's page (a form, never a link), which sets the cookie
	if (user.role !== 'doctor' || cookies.get(VIEW_AS_COOKIE) !== user.id) redirect(303, `/usuarios/${user.id}`);
	return { user, accessLog: await adminAccessLog(db, user.id, 20) };
};

export const actions: Actions = {
	exit: async ({ params, cookies }) => {
		clearViewAs(cookies);
		redirect(303, isUuid(params.userId) ? `/usuarios/${params.userId}` : '/usuarios');
	}
};
