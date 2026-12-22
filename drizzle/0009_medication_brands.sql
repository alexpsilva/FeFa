CREATE TABLE "medication_brands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"medication_id" uuid NOT NULL,
	"brand" text NOT NULL,
	"brand_search" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "medication_brands" ADD CONSTRAINT "medication_brands_medication_id_medications_id_fk" FOREIGN KEY ("medication_id") REFERENCES "public"."medications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "medication_brands_medication_brand_key" ON "medication_brands" USING btree ("medication_id","brand_search");--> statement-breakpoint
CREATE INDEX "medication_brands_brand_search_trgm_idx" ON "medication_brands" USING gin ("brand_search" gin_trgm_ops);--> statement-breakpoint
-- Brand names belong to the shared catalog only (rows with no doctor), and nobody changes or deletes
-- them: a migration may only add new ones.
CREATE FUNCTION "fefa_brand_on_catalog_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "medications" WHERE "id" = NEW."medication_id" AND "doctor_id" IS NULL) THEN
		RAISE EXCEPTION 'Brand names belong to the shared medication catalog only'
			USING ERRCODE = 'check_violation';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "medication_brands_catalog_only" BEFORE INSERT ON "medication_brands" FOR EACH ROW EXECUTE FUNCTION fefa_brand_on_catalog_only();
--> statement-breakpoint
CREATE FUNCTION "fefa_refuse_brand_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'FeFa never changes or deletes brand names of the shared catalog'
		USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "medication_brands_refuse_change" BEFORE UPDATE OR DELETE ON "medication_brands" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_brand_change();
