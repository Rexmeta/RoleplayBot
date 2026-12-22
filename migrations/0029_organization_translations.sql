CREATE TABLE IF NOT EXISTS "organization_translations" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" varchar NOT NULL,
  "source_locale" varchar(10) DEFAULT 'ko' NOT NULL,
  "locale" varchar(10) NOT NULL,
  "name" varchar NOT NULL,
  "description" text,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "organization_translations" ADD CONSTRAINT "organization_translations_organization_id_fk"
    FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "organization_translations" ADD CONSTRAINT "organization_translations_source_locale_fk"
    FOREIGN KEY ("source_locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "organization_translations" ADD CONSTRAINT "organization_translations_locale_fk"
    FOREIGN KEY ("locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "idx_organization_translations_org_locale" ON "organization_translations" USING btree ("organization_id","locale");
