ALTER TABLE "users" ADD COLUMN "crm_number" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "crm_uf" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "office_address" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_crm_number_check" CHECK ("users"."crm_number" is null or "users"."crm_number" ~ '^[0-9]{1,10}$');--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_crm_uf_check" CHECK ("users"."crm_uf" is null or "users"."crm_uf" in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_office_address_check" CHECK ("users"."office_address" is null or length(btrim("users"."office_address")) between 1 and 500);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_phone_check" CHECK ("users"."phone" is null or "users"."phone" ~ '^[0-9]{8,15}$');--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_professional_data_check" CHECK ("users"."role" = 'doctor' or ("users"."crm_number" is null and "users"."crm_uf" is null and "users"."office_address" is null and "users"."phone" is null));
