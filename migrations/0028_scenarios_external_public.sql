ALTER TABLE "scenarios" ADD COLUMN IF NOT EXISTS "is_external_public" boolean DEFAULT false NOT NULL;
