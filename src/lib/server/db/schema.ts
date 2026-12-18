import { sql } from 'drizzle-orm';
import {
	boolean,
	date,
	index,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';

const timestamps = {
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
};

/** A doctor account. Doctors are invited manually by the operator (see scripts/doctor.js). */
export const doctors = pgTable(
	'doctors',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		name: text('name').notNull(),
		/** Stored lowercased; matched against the verified Google account email. */
		email: text('email').notNull(),
		active: boolean('active').notNull().default(true),
		...timestamps
	},
	(t) => [uniqueIndex('doctors_email_key').on(t.email)]
);

/**
 * Server-side record of a refresh token. Only a SHA-256 hash of the token is stored.
 * Tokens rotate on every use; tokens issued from one sign-in share a family, and reuse of a
 * rotated token revokes the whole family.
 */
export const refreshTokens = pgTable(
	'refresh_tokens',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		doctorId: uuid('doctor_id')
			.notNull()
			.references(() => doctors.id),
		familyId: uuid('family_id').notNull(),
		tokenHash: text('token_hash').notNull(),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		rotatedAt: timestamp('rotated_at', { withTimezone: true }),
		revokedAt: timestamp('revoked_at', { withTimezone: true })
	},
	(t) => [
		uniqueIndex('refresh_tokens_token_hash_key').on(t.tokenHash),
		index('refresh_tokens_doctor_idx').on(t.doctorId),
		index('refresh_tokens_family_idx').on(t.familyId)
	]
);

export const patients = pgTable(
	'patients',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		doctorId: uuid('doctor_id')
			.notNull()
			.references(() => doctors.id),
		name: text('name').notNull(),
		/** Lowercased name without accents, used for search and duplicate warnings. */
		nameSearch: text('name_search').notNull(),
		/** Calendar date, no time zone. Age is derived from it. */
		birthDate: date('birth_date', { mode: 'string' }),
		/** Digits only. Not unique: duplicates are warned about, never rejected. */
		cpf: text('cpf'),
		phones: text('phones').array().notNull().default(sql`'{}'::text[]`),
		address: text('address'),
		note: text('note'),
		...timestamps,
		createdBy: uuid('created_by')
			.notNull()
			.references(() => doctors.id),
		updatedBy: uuid('updated_by')
			.notNull()
			.references(() => doctors.id),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		deletedBy: uuid('deleted_by').references(() => doctors.id)
	},
	(t) => [
		index('patients_doctor_name_idx').on(t.doctorId, t.nameSearch),
		index('patients_doctor_cpf_idx').on(t.doctorId, t.cpf),
		index('patients_name_search_trgm_idx').using('gin', sql`${t.nameSearch} gin_trgm_ops`)
	]
);

/** A clinical encounter (consulta): a dated free-text note in the patient's history. */
export const encounters = pgTable(
	'encounters',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** Denormalised owner, so every query can filter by doctor directly. */
		doctorId: uuid('doctor_id')
			.notNull()
			.references(() => doctors.id),
		patientId: uuid('patient_id')
			.notNull()
			.references(() => patients.id),
		/** The day the encounter happened, as the doctor entered it (Brazilian calendar day). */
		occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
		note: text('note').notNull(),
		...timestamps,
		createdBy: uuid('created_by')
			.notNull()
			.references(() => doctors.id),
		updatedBy: uuid('updated_by')
			.notNull()
			.references(() => doctors.id),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		deletedBy: uuid('deleted_by').references(() => doctors.id)
	},
	(t) => [index('encounters_patient_idx').on(t.doctorId, t.patientId, t.occurredOn)]
);

/**
 * Append-only record of who created, changed or soft-deleted a clinical record and when.
 * `before` holds the previous values of a changed record, so corrections keep their history.
 */
export const auditEvents = pgTable(
	'audit_events',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		actorId: uuid('actor_id')
			.notNull()
			.references(() => doctors.id),
		entity: text('entity', { enum: ['patient', 'encounter'] }).notNull(),
		entityId: uuid('entity_id').notNull(),
		action: text('action', { enum: ['create', 'update', 'delete', 'restore'] }).notNull(),
		before: jsonb('before'),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('audit_events_entity_idx').on(t.entity, t.entityId, t.at)]
);

export type Doctor = typeof doctors.$inferSelect;
export type Patient = typeof patients.$inferSelect;
export type Encounter = typeof encounters.$inferSelect;
export type AuditEvent = typeof auditEvents.$inferSelect;
