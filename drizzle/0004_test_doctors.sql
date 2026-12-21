ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "admin_access_events" ADD COLUMN "method" text DEFAULT 'GET' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "test_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_email_check" CHECK (("users"."email" is null) = ("users"."test_expires_at" is not null));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_test_doctor_check" CHECK ("users"."test_expires_at" is null or "users"."role" = 'doctor');--> statement-breakpoint
-- Guard written for Alex's rule that only test doctors are ever deleted for good: the database
-- itself refuses to delete a row unless it belongs to a test doctor, whatever the app does.
-- (Soft deletes are updates and are not affected.)
CREATE FUNCTION "fefa_is_test_doctor"(user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
	SELECT EXISTS (SELECT 1 FROM "users" WHERE "id" = user_id AND "test_expires_at" IS NOT NULL)
$$;
--> statement-breakpoint
CREATE FUNCTION "fefa_refuse_real_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	owner uuid;
	allowed boolean;
BEGIN
	IF TG_TABLE_NAME = 'users' THEN
		allowed := OLD."test_expires_at" IS NOT NULL;
	ELSIF TG_TABLE_NAME = 'audit_events' THEN
		allowed := fefa_is_test_doctor(OLD."actor_id")
			OR (OLD."entity" = 'user' AND fefa_is_test_doctor(OLD."entity_id"));
	ELSE
		IF TG_TABLE_NAME = 'admin_access_events' OR TG_TABLE_NAME = 'refresh_tokens' THEN
			owner := OLD."user_id";
		ELSE
			owner := OLD."doctor_id";
		END IF;
		allowed := owner IS NOT NULL AND fefa_is_test_doctor(owner);
	END IF;
	IF NOT allowed THEN
		RAISE EXCEPTION 'FeFa never deletes % rows for good unless they belong to a test doctor', TG_TABLE_NAME
			USING ERRCODE = 'restrict_violation';
	END IF;
	RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "users_refuse_real_delete" BEFORE DELETE ON "users" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
--> statement-breakpoint
CREATE TRIGGER "patients_refuse_real_delete" BEFORE DELETE ON "patients" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
--> statement-breakpoint
CREATE TRIGGER "encounters_refuse_real_delete" BEFORE DELETE ON "encounters" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
--> statement-breakpoint
CREATE TRIGGER "prescription_items_refuse_real_delete" BEFORE DELETE ON "prescription_items" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
--> statement-breakpoint
CREATE TRIGGER "medications_refuse_real_delete" BEFORE DELETE ON "medications" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
--> statement-breakpoint
CREATE TRIGGER "audit_events_refuse_real_delete" BEFORE DELETE ON "audit_events" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
--> statement-breakpoint
CREATE TRIGGER "admin_access_events_refuse_real_delete" BEFORE DELETE ON "admin_access_events" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
--> statement-breakpoint
CREATE TRIGGER "refresh_tokens_refuse_real_delete" BEFORE DELETE ON "refresh_tokens" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
