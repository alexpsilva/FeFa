CREATE TABLE "login_failures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"ip" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "password_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "password_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "password_links" ADD CONSTRAINT "password_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_links" ADD CONSTRAINT "password_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "login_failures_email_idx" ON "login_failures" USING btree ("email","at");--> statement-breakpoint
CREATE INDEX "login_failures_ip_idx" ON "login_failures" USING btree ("ip","at");--> statement-breakpoint
CREATE UNIQUE INDEX "password_links_token_hash_key" ON "password_links" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "password_links_user_idx" ON "password_links" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_test_doctor_password_check" CHECK ("users"."test_expires_at" is null or "users"."password_hash" is null);--> statement-breakpoint
-- Password links are history: like every other record, the database refuses to delete them
-- unless they belong to a test doctor (who never has one). login_failures has no such guard on
-- purpose: it is operational data that the daily cleanup deletes after a day.
CREATE OR REPLACE FUNCTION "fefa_refuse_real_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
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
		IF TG_TABLE_NAME IN ('admin_access_events', 'refresh_tokens', 'password_links') THEN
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
CREATE TRIGGER "password_links_refuse_real_delete" BEFORE DELETE ON "password_links" FOR EACH ROW EXECUTE FUNCTION fefa_refuse_real_delete();
