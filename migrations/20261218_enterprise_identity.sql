BEGIN;
CREATE TABLE IF NOT EXISTS enterprise_identities (
 user_id varchar PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 org_id varchar NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 tenant_id uuid NOT NULL, object_id uuid NOT NULL,
 department text, title text, job_function text,
 enabled boolean NOT NULL, revision uuid NOT NULL DEFAULT gen_random_uuid(),
 UNIQUE(tenant_id,object_id)
);
CREATE INDEX IF NOT EXISTS enterprise_identity_org ON enterprise_identities(org_id,tenant_id,user_id);
CREATE TABLE IF NOT EXISTS enterprise_sessions (
 digest text PRIMARY KEY, user_id varchar NOT NULL REFERENCES enterprise_identities(user_id) ON DELETE CASCADE,
 revision uuid NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS enterprise_sessions_expiry ON enterprise_sessions(expires_at);
CREATE INDEX IF NOT EXISTS enterprise_sessions_user ON enterprise_sessions(user_id);
-- Direct admin changes must invalidate old sessions even if later reversed.
CREATE OR REPLACE FUNCTION revoke_enterprise_user_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM enterprise_sessions WHERE user_id=NEW.id;
  UPDATE enterprise_identities SET revision=gen_random_uuid() WHERE user_id=NEW.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS enterprise_user_access_change ON users;
CREATE TRIGGER enterprise_user_access_change AFTER UPDATE OF organization_id,company_id,role,is_active,is_anonymized ON users
 FOR EACH ROW WHEN (
   OLD.organization_id IS DISTINCT FROM NEW.organization_id OR
   OLD.company_id IS DISTINCT FROM NEW.company_id OR
   OLD.role IS DISTINCT FROM NEW.role OR
   OLD.is_active IS DISTINCT FROM NEW.is_active OR
   OLD.is_anonymized IS DISTINCT FROM NEW.is_anonymized)
 EXECUTE FUNCTION revoke_enterprise_user_sessions();
COMMIT;
