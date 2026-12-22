import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	customType,
	date,
	foreignKey,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';

/** Raw bytes (PostgreSQL bytea), for template images and the PDFs issued from them. */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
	dataType: () => 'bytea'
});

const timestamps = {
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
};

/** The profiles a user can have. Only doctors own patient records. */
export const USER_ROLES = ['admin', 'doctor'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** How long a test doctor lives before it is deleted for good (decided with Alex, 2026-12-20). */
export const TEST_DOCTOR_DAYS = 7;

/**
 * A user account. Doctors are added by an admin on the Usuários screen; admins are added only
 * directly in the database. An admin owns no patient records and may only read a doctor's
 * records through the read-only "Ver como" mode.
 *
 * A test doctor (test_expires_at set) exists only for an admin to try every doctor flow with
 * "Entrar como". It has no email, never signs in, and once it expires it and all of its data are
 * deleted for good. Database triggers refuse to delete any other account or record.
 */
export const users = pgTable(
	'users',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		name: text('name').notNull(),
		/** Stored lowercased; matched against the verified Google account email. Null only for test doctors. */
		email: text('email'),
		role: text('role', { enum: USER_ROLES }).notNull().default('doctor'),
		active: boolean('active').notNull().default(true),
		/** Set only for test doctors: after this moment the account is gone and gets deleted. */
		testExpiresAt: timestamp('test_expires_at', { withTimezone: true }),
		...timestamps
	},
	(t) => [
		uniqueIndex('users_email_key').on(t.email),
		check('users_role_check', sql`${t.role} in ('admin', 'doctor')`),
		// Real accounts sign in with their email; test doctors have none
		check('users_email_check', sql`(${t.email} is null) = (${t.testExpiresAt} is not null)`),
		check('users_test_doctor_check', sql`${t.testExpiresAt} is null or ${t.role} = 'doctor'`)
	]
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
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id),
		familyId: uuid('family_id').notNull(),
		tokenHash: text('token_hash').notNull(),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		rotatedAt: timestamp('rotated_at', { withTimezone: true }),
		revokedAt: timestamp('revoked_at', { withTimezone: true })
	},
	(t) => [
		uniqueIndex('refresh_tokens_token_hash_key').on(t.tokenHash),
		index('refresh_tokens_user_idx').on(t.userId),
		index('refresh_tokens_family_idx').on(t.familyId)
	]
);

export const patients = pgTable(
	'patients',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		doctorId: uuid('doctor_id')
			.notNull()
			.references(() => users.id),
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
			.references(() => users.id),
		updatedBy: uuid('updated_by')
			.notNull()
			.references(() => users.id),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		deletedBy: uuid('deleted_by').references(() => users.id)
	},
	(t) => [
		index('patients_doctor_name_idx').on(t.doctorId, t.nameSearch),
		index('patients_doctor_cpf_idx').on(t.doctorId, t.cpf),
		index('patients_name_search_trgm_idx').using('gin', sql`${t.nameSearch} gin_trgm_ops`),
		// Lets other tables require, in the database itself, that a row's doctor owns its patient.
		unique('patients_doctor_id_id_key').on(t.doctorId, t.id)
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
			.references(() => users.id),
		patientId: uuid('patient_id')
			.notNull()
			.references(() => patients.id),
		/** The day the encounter happened, as the doctor entered it (Brazilian calendar day). */
		occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
		note: text('note').notNull(),
		...timestamps,
		createdBy: uuid('created_by')
			.notNull()
			.references(() => users.id),
		updatedBy: uuid('updated_by')
			.notNull()
			.references(() => users.id),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		deletedBy: uuid('deleted_by').references(() => users.id)
	},
	(t) => [
		index('encounters_patient_idx').on(t.doctorId, t.patientId, t.occurredOn),
		unique('encounters_doctor_id_id_key').on(t.doctorId, t.id),
		// The database refuses an encounter whose patient belongs to another doctor.
		foreignKey({
			name: 'encounters_patient_same_doctor_fk',
			columns: [t.doctorId, t.patientId],
			foreignColumns: [patients.doctorId, patients.id]
		})
	]
);

/**
 * Medication names offered while prescribing. Rows with no doctor are the shared, read-only
 * starting catalog (generic names, loaded by migrations); no doctor can change them. Rows with a
 * doctor are medications that doctor registered, visible only to that doctor.
 */
export const medications = pgTable(
	'medications',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** Null for the shared catalog; otherwise the doctor who registered it. */
		doctorId: uuid('doctor_id').references(() => users.id),
		/** As shown and printed, e.g. "Losartana potássica 50 mg, comprimido". */
		name: text('name').notNull(),
		/** Lowercased name without accents, for search and to avoid duplicates. */
		nameSearch: text('name_search').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('medications_catalog_name_key').on(t.nameSearch).where(sql`${t.doctorId} is null`),
		uniqueIndex('medications_doctor_name_key').on(t.doctorId, t.nameSearch).where(sql`${t.doctorId} is not null`),
		index('medications_name_search_trgm_idx').using('gin', sql`${t.nameSearch} gin_trgm_ops`)
	]
);

/**
 * One medication in a patient's prescription, from the encounter where the doctor started it to
 * the encounter where it was stopped (null while it is still taken). A dose change stops the item
 * and starts a new one that points back to it with `replacesId`. The prescription at any moment
 * is derived from these intervals; typo corrections edit an item in place and are audited.
 */
export const prescriptionItems = pgTable(
	'prescription_items',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** Denormalised owner, so every query can filter by doctor directly. */
		doctorId: uuid('doctor_id')
			.notNull()
			.references(() => users.id),
		patientId: uuid('patient_id')
			.notNull()
			.references(() => patients.id),
		/** The catalog or doctor medication picked, when there was one. */
		medicationId: uuid('medication_id').references(() => medications.id),
		/** The name as prescribed, kept even if the catalog changes later. */
		medicationName: text('medication_name').notNull(),
		/** How the patient takes it (posologia), free text. */
		dosage: text('dosage'),
		/** Optional planned last day, for time-limited treatments. Calendar day, no time zone. */
		endsOn: date('ends_on', { mode: 'string' }),
		/** Prescribed by another doctor (the patient already took it). */
		fromOtherDoctor: boolean('from_other_doctor').notNull().default(false),
		otherDoctorName: text('other_doctor_name'),
		startedEncounterId: uuid('started_encounter_id')
			.notNull()
			.references(() => encounters.id),
		stoppedEncounterId: uuid('stopped_encounter_id').references(() => encounters.id),
		replacesId: uuid('replaces_id').references((): AnyPgColumn => prescriptionItems.id),
		...timestamps,
		createdBy: uuid('created_by')
			.notNull()
			.references(() => users.id),
		updatedBy: uuid('updated_by')
			.notNull()
			.references(() => users.id),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		deletedBy: uuid('deleted_by').references(() => users.id)
	},
	(t) => [
		index('prescription_items_patient_idx').on(t.doctorId, t.patientId),
		index('prescription_items_started_idx').on(t.startedEncounterId),
		index('prescription_items_stopped_idx').on(t.stoppedEncounterId),
		// The database refuses an item whose patient or encounters belong to another doctor.
		foreignKey({
			name: 'prescription_items_patient_same_doctor_fk',
			columns: [t.doctorId, t.patientId],
			foreignColumns: [patients.doctorId, patients.id]
		}),
		foreignKey({
			name: 'prescription_items_started_same_doctor_fk',
			columns: [t.doctorId, t.startedEncounterId],
			foreignColumns: [encounters.doctorId, encounters.id]
		}),
		foreignKey({
			name: 'prescription_items_stopped_same_doctor_fk',
			columns: [t.doctorId, t.stoppedEncounterId],
			foreignColumns: [encounters.doctorId, encounters.id]
		})
	]
);

/**
 * Append-only record of who created, changed or soft-deleted a clinical record or a user account,
 * and when.
 * `before` holds the previous values of a changed record, so corrections keep their history.
 */
export const auditEvents = pgTable(
	'audit_events',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		actorId: uuid('actor_id')
			.notNull()
			.references(() => users.id),
		entity: text('entity', { enum: ['patient', 'encounter', 'prescription_item', 'user'] }).notNull(),
		entityId: uuid('entity_id').notNull(),
		action: text('action', { enum: ['create', 'update', 'delete', 'restore', 'activate', 'deactivate'] }).notNull(),
		before: jsonb('before'),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('audit_events_entity_idx').on(t.entity, t.entityId, t.at)]
);

/**
 * Every page an admin opened in "Ver como", and every write in "Entrar como" on a test doctor:
 * which admin, whose records and which address, so access to clinical data by an admin is always
 * on record.
 */
export const adminAccessEvents = pgTable(
	'admin_access_events',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		adminId: uuid('admin_id')
			.notNull()
			.references(() => users.id),
		/** The doctor whose records were shown. */
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id),
		/** GET for a page opened; POST for a write, which only "Entrar como" on a test doctor allows. */
		method: text('method').notNull().default('GET'),
		path: text('path').notNull(),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('admin_access_events_user_idx').on(t.userId, t.at)]
);

/** A rectangle on the template image, as fractions (0 to 1) of its width and height. */
export type TemplateArea = { x: number; y: number; w: number; h: number };
/** Where text may go on a template: the medication list always; patient and date only if marked. */
export type TemplateAreas = { medications: TemplateArea; patient: TemplateArea | null; date: TemplateArea | null };

export const PAPER_SIZES = ['A4', 'A5'] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

/**
 * A doctor's prescription template: the background image and where text may go on it. A template
 * is never changed: saving creates a new version, so a prescription issued earlier keeps the
 * template it was issued with. The doctor's current template is their highest version.
 */
export const prescriptionTemplates = pgTable(
	'prescription_templates',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		doctorId: uuid('doctor_id')
			.notNull()
			.references(() => users.id),
		version: integer('version').notNull(),
		image: bytea('image').notNull(),
		imageType: text('image_type', { enum: ['image/jpeg', 'image/png'] }).notNull(),
		imageWidth: integer('image_width').notNull(),
		imageHeight: integer('image_height').notNull(),
		paper: text('paper', { enum: PAPER_SIZES }).notNull(),
		/** Size of the printed text, in points, chosen by the doctor. */
		fontSize: integer('font_size').notNull(),
		areas: jsonb('areas').$type<TemplateAreas>().notNull(),
		createdBy: uuid('created_by')
			.notNull()
			.references(() => users.id),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('prescription_templates_doctor_id_id_key').on(t.doctorId, t.id),
		unique('prescription_templates_doctor_version_key').on(t.doctorId, t.version),
		check('prescription_templates_font_size_check', sql`${t.fontSize} between 8 and 20`)
	]
);

/**
 * Every prescription a doctor exported, with the PDF exactly as it was generated (Alex,
 * 2026-12-21: keep the file, for traceability and to hand the same file back). An export of a
 * prescription that has not changed since (same patient name, date, medications, template
 * version and options: same content_hash) returns the stored PDF instead of making a new one.
 * Issued prescriptions are never changed or deleted (test doctors aside).
 */
export const issuedPrescriptions = pgTable(
	'issued_prescriptions',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		doctorId: uuid('doctor_id')
			.notNull()
			.references(() => users.id),
		patientId: uuid('patient_id').notNull(),
		/** The encounter whose resulting prescription was exported; null for "Prescrição atual". */
		encounterId: uuid('encounter_id'),
		templateId: uuid('template_id').notNull(),
		/** The date printed on the prescription. */
		prescribedOn: date('prescribed_on', { mode: 'string' }).notNull(),
		includesOtherDoctors: boolean('includes_other_doctors').notNull(),
		/** What was printed (patient name and medications), as plain data. */
		content: jsonb('content').notNull(),
		/** SHA-256 of the content, template and options: equal hash, same PDF. */
		contentHash: text('content_hash').notNull(),
		pdf: bytea('pdf').notNull(),
		pdfBytes: integer('pdf_bytes').notNull(),
		pages: integer('pages').notNull(),
		createdBy: uuid('created_by')
			.notNull()
			.references(() => users.id),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('issued_prescriptions_doctor_hash_key').on(t.doctorId, t.contentHash),
		index('issued_prescriptions_patient_idx').on(t.doctorId, t.patientId, t.createdAt),
		foreignKey({
			name: 'issued_prescriptions_patient_same_doctor_fk',
			columns: [t.doctorId, t.patientId],
			foreignColumns: [patients.doctorId, patients.id]
		}),
		foreignKey({
			name: 'issued_prescriptions_encounter_same_doctor_fk',
			columns: [t.doctorId, t.encounterId],
			foreignColumns: [encounters.doctorId, encounters.id]
		}),
		foreignKey({
			name: 'issued_prescriptions_template_same_doctor_fk',
			columns: [t.doctorId, t.templateId],
			foreignColumns: [prescriptionTemplates.doctorId, prescriptionTemplates.id]
		})
	]
);

export type User = typeof users.$inferSelect;
export type Patient = typeof patients.$inferSelect;
export type Encounter = typeof encounters.$inferSelect;
export type AuditEvent = typeof auditEvents.$inferSelect;
export type Medication = typeof medications.$inferSelect;
export type PrescriptionItem = typeof prescriptionItems.$inferSelect;
export type PrescriptionTemplate = typeof prescriptionTemplates.$inferSelect;
export type IssuedPrescription = typeof issuedPrescriptions.$inferSelect;
