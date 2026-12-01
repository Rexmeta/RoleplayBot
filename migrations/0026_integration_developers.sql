CREATE TABLE IF NOT EXISTS "integration_developers" (
  "user_id" varchar PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "service_name" varchar(100) NOT NULL,
  "purpose" text NOT NULL DEFAULT '',
  "status" varchar(20) NOT NULL DEFAULT 'pending',
  "allowed_scenario_ids" text[] NOT NULL DEFAULT '{}'::text[],
  "max_active_keys" integer NOT NULL DEFAULT 3,
  "reviewed_by_user_id" varchar REFERENCES "users"("id"),
  "reviewed_at" timestamp,
  "review_note" text,
  "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "idx_integration_developers_status" ON "integration_developers"("status");
