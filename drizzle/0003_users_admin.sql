CREATE TABLE "admin_access_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"path" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Accounts are now "users" with a profile (role). The rename keeps every row and id.
ALTER TABLE "doctors" RENAME TO "users";--> statement-breakpoint
ALTER TABLE "users" RENAME CONSTRAINT "doctors_pkey" TO "users_pkey";--> statement-breakpoint
ALTER INDEX "doctors_email_key" RENAME TO "users_email_key";--> statement-breakpoint
ALTER TABLE "refresh_tokens" RENAME COLUMN "doctor_id" TO "user_id";--> statement-breakpoint
ALTER INDEX "refresh_tokens_doctor_idx" RENAME TO "refresh_tokens_user_idx";--> statement-breakpoint
-- Every existing account is a doctor. Admins are set only directly in the database.
ALTER TABLE "users" ADD COLUMN "role" text DEFAULT 'doctor' NOT NULL;--> statement-breakpoint
ALTER TABLE "admin_access_events" ADD CONSTRAINT "admin_access_events_admin_id_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_access_events" ADD CONSTRAINT "admin_access_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_access_events_user_idx" ON "admin_access_events" USING btree ("user_id","at");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("users"."role" in ('admin', 'doctor'));
--> statement-breakpoint
ALTER TABLE "audit_events" RENAME CONSTRAINT "audit_events_actor_id_doctors_id_fk" TO "audit_events_actor_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "encounters" RENAME CONSTRAINT "encounters_doctor_id_doctors_id_fk" TO "encounters_doctor_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "encounters" RENAME CONSTRAINT "encounters_created_by_doctors_id_fk" TO "encounters_created_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "encounters" RENAME CONSTRAINT "encounters_updated_by_doctors_id_fk" TO "encounters_updated_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "encounters" RENAME CONSTRAINT "encounters_deleted_by_doctors_id_fk" TO "encounters_deleted_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "medications" RENAME CONSTRAINT "medications_doctor_id_doctors_id_fk" TO "medications_doctor_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "patients" RENAME CONSTRAINT "patients_doctor_id_doctors_id_fk" TO "patients_doctor_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "patients" RENAME CONSTRAINT "patients_created_by_doctors_id_fk" TO "patients_created_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "patients" RENAME CONSTRAINT "patients_updated_by_doctors_id_fk" TO "patients_updated_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "patients" RENAME CONSTRAINT "patients_deleted_by_doctors_id_fk" TO "patients_deleted_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "prescription_items" RENAME CONSTRAINT "prescription_items_doctor_id_doctors_id_fk" TO "prescription_items_doctor_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "prescription_items" RENAME CONSTRAINT "prescription_items_created_by_doctors_id_fk" TO "prescription_items_created_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "prescription_items" RENAME CONSTRAINT "prescription_items_updated_by_doctors_id_fk" TO "prescription_items_updated_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "prescription_items" RENAME CONSTRAINT "prescription_items_deleted_by_doctors_id_fk" TO "prescription_items_deleted_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "refresh_tokens" RENAME CONSTRAINT "refresh_tokens_doctor_id_doctors_id_fk" TO "refresh_tokens_user_id_users_id_fk";