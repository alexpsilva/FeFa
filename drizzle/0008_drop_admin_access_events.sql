-- Alex decided on 2026-12-22 to stop recording the pages admins open in "Ver como" and the writes
-- in "Entrar como". The table and its rows go for good; its delete guard trigger goes with it.
-- No CASCADE: if anything else ever came to depend on this table, the migration stops instead.
DROP TABLE "admin_access_events";--> statement-breakpoint
-- Same guard as in 0006, without the dropped table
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
		IF TG_TABLE_NAME IN ('refresh_tokens', 'password_links') THEN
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
