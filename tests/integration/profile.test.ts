// The doctor's professional data ("Meus dados"), printed on prescriptions. Fictional data only.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { findActiveUser, findDoctor } from '../../src/lib/server/auth/accounts';
import { auditEvents, users } from '../../src/lib/server/db/schema';
import { getProfile, updateProfile } from '../../src/lib/server/profile';
import { createTestDoctor, userHistory } from '../../src/lib/server/users';
import { createAdmin, createDoctor, openTestDb, truncateAll } from './helpers';

const { db, close } = openTestDb();
afterAll(close);
beforeEach(() => truncateAll(db));

const PROFILE = { crmNumber: '123456', crmUf: 'RJ', officeAddress: 'Rua do Consultório Fictício, 10', phone: null };

const profileEvents = (id: string) =>
	db.select().from(auditEvents).where(and(eq(auditEvents.entityId, id), eq(auditEvents.action, 'profile_update')));

describe('professional data', () => {
	it('starts empty, so the doctor must fill it in before using FeFa', async () => {
		const doctor = await createDoctor(db);
		expect(await getProfile(db, doctor.id)).toEqual({ crmNumber: null, crmUf: null, officeAddress: null, phone: null });
		expect(await findActiveUser(db, doctor.id)).toMatchObject({ profileComplete: false });
	});

	it('is saved with its history, and counts as complete without the phone', async () => {
		const doctor = await createDoctor(db);
		expect(await updateProfile(db, doctor.id, doctor.id, PROFILE)).toEqual({ wasComplete: false });
		expect(await getProfile(db, doctor.id)).toEqual(PROFILE);
		expect(await findActiveUser(db, doctor.id)).toMatchObject({ profileComplete: true });

		// Saving the same values again records nothing
		expect(await updateProfile(db, doctor.id, doctor.id, { ...PROFILE, officeAddress: '  Rua do Consultório Fictício, 10 ' })).toEqual({ wasComplete: true });
		expect(await profileEvents(doctor.id)).toHaveLength(1);

		await updateProfile(db, doctor.id, doctor.id, { ...PROFILE, crmUf: 'SP', phone: '2134567890' });
		const events = await profileEvents(doctor.id);
		expect(events).toHaveLength(2);
		const latest = events.find((e) => (e.before as { crmUf: string | null }).crmUf === 'RJ');
		expect(latest).toMatchObject({ actorId: doctor.id, entity: 'user', before: PROFILE });
		expect((await userHistory(db, doctor.id)).map((e) => e.action)).toEqual(['profile_update', 'profile_update']);
	});

	it('an admin fills it in for a test doctor, and the history says it was the admin', async () => {
		const admin = await createAdmin(db, { name: 'Admin Fictício' });
		const testDoctor = await createTestDoctor(db, admin.id, 'Dra. Teste');
		expect(await findDoctor(db, testDoctor.id)).toMatchObject({ profileComplete: false });
		expect(await updateProfile(db, admin.id, testDoctor.id, PROFILE)).toEqual({ wasComplete: false });
		expect(await findDoctor(db, testDoctor.id)).toMatchObject({ profileComplete: true });
		const [event] = await userHistory(db, testDoctor.id);
		expect(event).toMatchObject({ action: 'profile_update', actorName: 'Admin Fictício' });
	});

	it('only doctors have professional data', async () => {
		const admin = await createAdmin(db);
		expect(await getProfile(db, admin.id)).toBeNull();
		expect(await updateProfile(db, admin.id, admin.id, PROFILE)).toBeNull();
		await expect(db.update(users).set({ crmNumber: '1', crmUf: 'RJ' }).where(eq(users.id, admin.id))).rejects.toThrow();
	});

	it('the database refuses malformed data, whatever the form let through', async () => {
		const doctor = await createDoctor(db);
		const set = (values: Partial<typeof users.$inferInsert>) => db.update(users).set(values).where(eq(users.id, doctor.id));
		await expect(set({ crmNumber: '12a' })).rejects.toThrow();
		await expect(set({ crmUf: 'XX' })).rejects.toThrow();
		await expect(set({ officeAddress: '   ' })).rejects.toThrow();
		await expect(set({ phone: '123' })).rejects.toThrow();
		await set({ crmNumber: '1234567890', crmUf: 'DF', officeAddress: 'Brasília', phone: '61987654321' });
		expect(await findActiveUser(db, doctor.id)).toMatchObject({ profileComplete: true });
	});
});
