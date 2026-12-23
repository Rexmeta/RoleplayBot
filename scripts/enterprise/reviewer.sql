-- psql -X -v ON_ERROR_STOP=1 -v action=grant -v org=... -v reviewer=... -v scenario=... -v days=14 -f scripts/enterprise/reviewer.sql
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL TIME ZONE 'UTC';
SELECT :'action' = 'grant' AS granting, :'action' = 'revoke' AS revoking \gset
\if :granting
  INSERT INTO assessment_reviewers(org,reviewer,scenario,starts_at,expires_at,revoked_at)
  SELECT o.id,u.id,s.id,now(),now()+make_interval(days => :'days'::integer),NULL
  FROM organizations o
  JOIN users u ON COALESCE(u.assigned_organization_id,u.organization_id)=o.id
  JOIN scenarios s ON s.organization_id=o.id
  WHERE o.id=:'org' AND u.id=:'reviewer' AND s.id=:'scenario'
    AND o.is_active AND u.is_active AND NOT u.is_anonymized AND NOT s.is_deleted
    AND u.role IN ('operator','admin')
    AND (u.assigned_category_id IS NULL OR u.assigned_category_id=s.category_id)
    AND :'days'::integer BETWEEN 1 AND 365
  ON CONFLICT (org,reviewer,scenario) DO UPDATE SET
    starts_at=CASE WHEN assessment_reviewers.revoked_at IS NULL AND assessment_reviewers.expires_at>now()
                   THEN assessment_reviewers.starts_at ELSE now() END,
    expires_at=EXCLUDED.expires_at, revoked_at=NULL
  RETURNING org,reviewer,scenario,starts_at,expires_at;
\elif :revoking
  UPDATE assessment_reviewers SET revoked_at=now()
    WHERE org=:'org' AND reviewer=:'reviewer' AND scenario=:'scenario' AND revoked_at IS NULL
    RETURNING org,reviewer,scenario,revoked_at;
\else
  DO $$ BEGIN RAISE EXCEPTION 'Expected grant or revoke'; END $$;
\endif
SELECT :ROW_COUNT::integer = 1 AS updated \gset
\if :updated
  COMMIT;
\else
  DO $$ BEGIN RAISE EXCEPTION 'No matching eligible reviewer assignment'; END $$;
\endif
