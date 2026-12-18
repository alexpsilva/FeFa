import { redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { getDb } from '#lib/server/config.ts';
import { doctors } from '#lib/server/db/schema.ts';
import { clearSession } from '#lib/server/auth/session.ts';
import { takeFlash } from '#lib/server/flash.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, cookies, url }) => {
	const [doctor] = await getDb()
		.select({ name: doctors.name, email: doctors.email })
		.from(doctors)
		.where(and(eq(doctors.id, locals.doctorId!), eq(doctors.active, true)));
	if (!doctor) {
		clearSession(cookies);
		redirect(303, `/login?next=${encodeURIComponent(url.pathname)}`);
	}
	return { doctor, flash: takeFlash(cookies) };
};
