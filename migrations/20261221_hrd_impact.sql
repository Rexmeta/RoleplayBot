BEGIN;
CREATE TABLE IF NOT EXISTS hrd_programs (
 id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,
 org varchar NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 scenario varchar NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
 title varchar NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 150),
 before_from timestamptz NOT NULL, training_start timestamptz NOT NULL,
 training_end timestamptz NOT NULL, after_until timestamptz NOT NULL,
 targets jsonb NOT NULL CHECK(jsonb_typeof(targets)='array'),
 cost_krw bigint CHECK(cost_krw BETWEEN 1 AND 9007199254740991),
 benefit_krw bigint CHECK(benefit_krw BETWEEN 0 AND 9007199254740991),
 enabled boolean NOT NULL DEFAULT false,
 CHECK(before_from<training_start AND training_start<training_end AND training_end<after_until),
 UNIQUE(id,org)
);
CREATE INDEX IF NOT EXISTS hrd_program_org ON hrd_programs(org,enabled);
CREATE TABLE IF NOT EXISTS hrd_completions (
 program varchar NOT NULL, org varchar NOT NULL,
 learner varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 completed_at timestamptz NOT NULL,
 department varchar NOT NULL CHECK(length(trim(department)) BETWEEN 1 AND 120),
 grade varchar NOT NULL CHECK(length(trim(grade)) BETWEEN 1 AND 120),
 job varchar NOT NULL CHECK(length(trim(job)) BETWEEN 1 AND 120),
 PRIMARY KEY(program,learner),
 FOREIGN KEY(program,org) REFERENCES hrd_programs(id,org) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS hrd_completion_user ON hrd_completions(learner);
CREATE OR REPLACE FUNCTION unlink_anonymized_hrd() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM hrd_completions WHERE learner=NEW.id;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS unlink_anonymized_hrd ON users;
CREATE TRIGGER unlink_anonymized_hrd AFTER UPDATE OF is_anonymized ON users
 FOR EACH ROW WHEN (NEW.is_anonymized AND NOT OLD.is_anonymized)
 EXECUTE FUNCTION unlink_anonymized_hrd();
COMMIT;
