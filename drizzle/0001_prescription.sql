ALTER TABLE "encounters" ADD CONSTRAINT "encounters_doctor_id_id_key" UNIQUE("doctor_id","id");
--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_doctor_id_id_key" UNIQUE("doctor_id","id");
--> statement-breakpoint
CREATE TABLE "medications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"doctor_id" uuid,
	"name" text NOT NULL,
	"name_search" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prescription_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"doctor_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"medication_id" uuid,
	"medication_name" text NOT NULL,
	"dosage" text,
	"ends_on" date,
	"from_other_doctor" boolean DEFAULT false NOT NULL,
	"other_doctor_name" text,
	"started_encounter_id" uuid NOT NULL,
	"stopped_encounter_id" uuid,
	"replaces_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid
);
--> statement-breakpoint
ALTER TABLE "medications" ADD CONSTRAINT "medications_doctor_id_doctors_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."doctors"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_doctor_id_doctors_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."doctors"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_medication_id_medications_id_fk" FOREIGN KEY ("medication_id") REFERENCES "public"."medications"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_started_encounter_id_encounters_id_fk" FOREIGN KEY ("started_encounter_id") REFERENCES "public"."encounters"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_stopped_encounter_id_encounters_id_fk" FOREIGN KEY ("stopped_encounter_id") REFERENCES "public"."encounters"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_replaces_id_prescription_items_id_fk" FOREIGN KEY ("replaces_id") REFERENCES "public"."prescription_items"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_created_by_doctors_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."doctors"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_updated_by_doctors_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."doctors"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_deleted_by_doctors_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."doctors"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_patient_same_doctor_fk" FOREIGN KEY ("doctor_id","patient_id") REFERENCES "public"."patients"("doctor_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_started_same_doctor_fk" FOREIGN KEY ("doctor_id","started_encounter_id") REFERENCES "public"."encounters"("doctor_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_stopped_same_doctor_fk" FOREIGN KEY ("doctor_id","stopped_encounter_id") REFERENCES "public"."encounters"("doctor_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "medications_catalog_name_key" ON "medications" USING btree ("name_search") WHERE "medications"."doctor_id" is null;
--> statement-breakpoint
CREATE UNIQUE INDEX "medications_doctor_name_key" ON "medications" USING btree ("doctor_id","name_search") WHERE "medications"."doctor_id" is not null;
--> statement-breakpoint
CREATE INDEX "medications_name_search_trgm_idx" ON "medications" USING gin ("name_search" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX "prescription_items_patient_idx" ON "prescription_items" USING btree ("doctor_id","patient_id");
--> statement-breakpoint
CREATE INDEX "prescription_items_started_idx" ON "prescription_items" USING btree ("started_encounter_id");
--> statement-breakpoint
CREATE INDEX "prescription_items_stopped_idx" ON "prescription_items" USING btree ("stopped_encounter_id");
--> statement-breakpoint
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_patient_same_doctor_fk" FOREIGN KEY ("doctor_id","patient_id") REFERENCES "public"."patients"("doctor_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- A doctor's prescription may use the shared catalog or that doctor's own medications only.
CREATE FUNCTION prescription_items_medication_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.medication_id IS NOT NULL AND EXISTS (
		SELECT 1 FROM medications m
		WHERE m.id = NEW.medication_id AND m.doctor_id IS NOT NULL AND m.doctor_id <> NEW.doctor_id
	) THEN
		RAISE EXCEPTION 'medication belongs to another doctor' USING ERRCODE = 'foreign_key_violation';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER prescription_items_medication_owner BEFORE INSERT OR UPDATE OF medication_id, doctor_id ON prescription_items
	FOR EACH ROW EXECUTE FUNCTION prescription_items_medication_owner();
