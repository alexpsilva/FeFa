// A doctor's professional data, printed on prescriptions (Lei 5.991/1973, art. 35): CRM number,
// CRM state, office address and an optional phone. The doctor fills them in on "Meus dados"
// before using anything else (hooks.server.ts); an admin does it for a test doctor in "Entrar
// como". Every change goes to the account's history (audit_events, entity 'user').
import { and, eq } from 'drizzle-orm';
import { isProfileComplete, type DoctorProfile } from '#lib/doctorProfile.ts';
import type { Db } from './db';
import { auditEvents, users } from './db/schema';
import { notExpired } from './auth/accounts';

const profileColumns = {
	crmNumber: users.crmNumber,
	crmUf: users.crmUf,
	officeAddress: users.officeAddress,
	phone: users.phone
};

/** A doctor account (real, or a test doctor that has not expired). */
const doctorAccount = (id: string) => and(eq(users.id, id), eq(users.role, 'doctor'), notExpired());

/** The doctor's professional data, or null when the id is not a doctor's. */
export async function getProfile(db: Db, doctorId: string): Promise<DoctorProfile | null> {
	const [row] = await db.select(profileColumns).from(users).where(doctorAccount(doctorId));
	return row ?? null;
}

/**
 * Saves the doctor's professional data. `actorId` is who made the change: the doctor, or the
 * admin using a test doctor. Returns whether the data was complete before this change, or null
 * when the id is not a doctor's. Saving the same values records nothing.
 */
export async function updateProfile(
	db: Db,
	actorId: string,
	doctorId: string,
	input: DoctorProfile
): Promise<{ wasComplete: boolean } | null> {
	return db.transaction(async (tx) => {
		const [before] = await tx.select(profileColumns).from(users).where(doctorAccount(doctorId)).for('update');
		if (!before) return null;
		const wasComplete = isProfileComplete(before);
		const after: DoctorProfile = {
			crmNumber: input.crmNumber,
			crmUf: input.crmUf,
			officeAddress: input.officeAddress?.trim() || null,
			phone: input.phone
		};
		const same = (Object.keys(after) as (keyof DoctorProfile)[]).every((k) => before[k] === after[k]);
		if (same) return { wasComplete };
		await tx
			.update(users)
			.set({ ...after, updatedAt: new Date() })
			.where(eq(users.id, doctorId));
		await tx.insert(auditEvents).values({ actorId, entity: 'user', entityId: doctorId, action: 'profile_update', before });
		return { wasComplete };
	});
}
