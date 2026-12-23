CREATE TABLE "import_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"doctor_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"file_name" text NOT NULL,
	"file_sha256" text NOT NULL,
	"file_bytes" integer NOT NULL,
	"patients" integer NOT NULL,
	"encounters" integer NOT NULL,
	"prescription_items" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_batches_doctor_id_id_key" UNIQUE("doctor_id","id")
);
--> statement-breakpoint
ALTER TABLE "encounters" ADD COLUMN "import_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "import_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "import_code" text;--> statement-breakpoint
ALTER TABLE "prescription_items" ADD COLUMN "import_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "started_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_doctor_id_users_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_batches_doctor_idx" ON "import_batches" USING btree ("doctor_id","created_at");--> statement-breakpoint
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_import_batch_same_doctor_fk" FOREIGN KEY ("doctor_id","import_batch_id") REFERENCES "public"."import_batches"("doctor_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_import_batch_same_doctor_fk" FOREIGN KEY ("doctor_id","import_batch_id") REFERENCES "public"."import_batches"("doctor_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_import_batch_same_doctor_fk" FOREIGN KEY ("doctor_id","import_batch_id") REFERENCES "public"."import_batches"("doctor_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "patients_doctor_import_code_key" ON "patients" USING btree ("doctor_id","import_code") WHERE "patients"."import_code" is not null;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_started_check" CHECK ("users"."role" = 'doctor' or "users"."started_at" is not null);--> statement-breakpoint
-- Data import (Alex, 2026-12-23): earlier records come in only while a doctor is in setup, and
-- "Iniciar consultório" is for good. The app checks both; the database refuses them too.
CREATE FUNCTION "fefa_import_only_in_setup"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "users" WHERE "id" = NEW."doctor_id" AND "role" = 'doctor' AND "started_at" IS NULL) THEN
		RAISE EXCEPTION 'FeFa imports records only into a doctor that is still in setup'
			USING ERRCODE = 'check_violation';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "import_batches_only_in_setup" BEFORE INSERT ON "import_batches" FOR EACH ROW EXECUTE FUNCTION fefa_import_only_in_setup();--> statement-breakpoint
-- An import is a record of what happened: never changed afterwards
CREATE TRIGGER "import_batches_refuse_update" BEFORE UPDATE ON "import_batches" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_update();--> statement-breakpoint
-- Only a test doctor's imports are ever deleted, with the test doctor
CREATE TRIGGER "import_batches_refuse_real_delete" BEFORE DELETE ON "import_batches" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();--> statement-breakpoint
CREATE FUNCTION "fefa_refuse_unstart"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF OLD."started_at" IS NOT NULL AND NEW."started_at" IS DISTINCT FROM OLD."started_at" THEN
		RAISE EXCEPTION 'FeFa never changes when a practice was started'
			USING ERRCODE = 'check_violation';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "users_refuse_unstart" BEFORE UPDATE OF "started_at" ON "users" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_unstart();
