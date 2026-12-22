CREATE TABLE "issued_prescriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"doctor_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"encounter_id" uuid,
	"template_id" uuid NOT NULL,
	"prescribed_on" date NOT NULL,
	"includes_other_doctors" boolean NOT NULL,
	"content" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"pdf" "bytea" NOT NULL,
	"pdf_bytes" integer NOT NULL,
	"pages" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issued_prescriptions_doctor_hash_key" UNIQUE("doctor_id","content_hash")
);
--> statement-breakpoint
CREATE TABLE "prescription_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"doctor_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"image" "bytea" NOT NULL,
	"image_type" text NOT NULL,
	"image_width" integer NOT NULL,
	"image_height" integer NOT NULL,
	"paper" text NOT NULL,
	"font_size" integer NOT NULL,
	"areas" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prescription_templates_doctor_id_id_key" UNIQUE("doctor_id","id"),
	CONSTRAINT "prescription_templates_doctor_version_key" UNIQUE("doctor_id","version"),
	CONSTRAINT "prescription_templates_font_size_check" CHECK ("prescription_templates"."font_size" between 8 and 20)
);
--> statement-breakpoint
ALTER TABLE "issued_prescriptions" ADD CONSTRAINT "issued_prescriptions_doctor_id_users_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issued_prescriptions" ADD CONSTRAINT "issued_prescriptions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issued_prescriptions" ADD CONSTRAINT "issued_prescriptions_patient_same_doctor_fk" FOREIGN KEY ("doctor_id","patient_id") REFERENCES "public"."patients"("doctor_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issued_prescriptions" ADD CONSTRAINT "issued_prescriptions_encounter_same_doctor_fk" FOREIGN KEY ("doctor_id","encounter_id") REFERENCES "public"."encounters"("doctor_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issued_prescriptions" ADD CONSTRAINT "issued_prescriptions_template_same_doctor_fk" FOREIGN KEY ("doctor_id","template_id") REFERENCES "public"."prescription_templates"("doctor_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prescription_templates" ADD CONSTRAINT "prescription_templates_doctor_id_users_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prescription_templates" ADD CONSTRAINT "prescription_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issued_prescriptions_patient_idx" ON "issued_prescriptions" USING btree ("doctor_id","patient_id","created_at");--> statement-breakpoint
-- Templates and issued prescriptions are deleted for good only with a test doctor (decision 0005)
CREATE TRIGGER "prescription_templates_refuse_real_delete" BEFORE DELETE ON "prescription_templates" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
--> statement-breakpoint
CREATE TRIGGER "issued_prescriptions_refuse_real_delete" BEFORE DELETE ON "issued_prescriptions" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
--> statement-breakpoint
-- Neither is ever changed: a new template is a new version, and an issued prescription is a record
-- of the file that was handed over.
CREATE FUNCTION "fefa_refuse_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'FeFa never changes % rows', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "prescription_templates_refuse_update" BEFORE UPDATE ON "prescription_templates" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_update();
--> statement-breakpoint
CREATE TRIGGER "issued_prescriptions_refuse_update" BEFORE UPDATE ON "issued_prescriptions" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_update();
