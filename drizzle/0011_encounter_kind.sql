ALTER TABLE "encounters" ADD COLUMN "kind" text DEFAULT 'consultation' NOT NULL;--> statement-breakpoint
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_kind_check" CHECK ("encounters"."kind" in ('consultation', 'prescription_change'));--> statement-breakpoint
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_prescription_change_note_check" CHECK ("encounters"."kind" = 'consultation' or "encounters"."note" = '');--> statement-breakpoint
-- Entries saved before this change from "Alterar prescrição" (no text, only medication changes)
-- are shown as prescription changes from now on.
UPDATE "encounters" e SET "kind" = 'prescription_change'
WHERE e."note" = '' AND EXISTS (
	SELECT 1 FROM "prescription_items" i
	WHERE i."doctor_id" = e."doctor_id" AND i."deleted_at" IS NULL
		AND (i."started_encounter_id" = e."id" OR i."stopped_encounter_id" = e."id")
);
