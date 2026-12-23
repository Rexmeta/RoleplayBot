BEGIN;
-- Stop installation on a drifted schema rather than issuing misleading receipts.
DO $check$
DECLARE edge record;
BEGIN
 FOR edge IN SELECT * FROM (VALUES
 ('persona_runs','scenario_runs','scenario_run_id'),
 ('chat_messages','persona_runs','persona_run_id'),
 ('voice_utterances','persona_runs','persona_run_id'),
 ('simulation_events','persona_runs','persona_run_id'),
 ('feedbacks','persona_runs','persona_run_id'),
 ('coach_attempts','feedbacks','feedback_id'),
 ('coach_tasks','coach_attempts','attempt_id'),
 ('conversation_ledger_runs','persona_runs','persona_run_id'),
 ('conversation_ledger_utterances','conversation_ledger_runs','persona_run_id'),
 ('conversation_ledger_snapshots','conversation_ledger_runs','persona_run_id'),
 ('conversation_ledger_events','conversation_ledger_runs','persona_run_id'),
 ('conversation_ledger_reports','persona_runs','persona_run_id'),
 ('enterprise_sessions','enterprise_identities','user_id')
 ) AS edges(child_table,parent_table,child_column)
 LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k
   JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1]
   WHERE k.contype='f' AND k.confdeltype='c' AND k.convalidated
   AND k.conrelid=to_regclass(edge.child_table) AND k.confrelid=to_regclass(edge.parent_table)
   AND array_length(k.conkey,1)=1 AND a.attname=edge.child_column)
  THEN RAISE EXCEPTION 'Missing validated cascade for %.%',edge.child_table,edge.child_column;
  END IF;
 END LOOP;
END; $check$;
CREATE TABLE IF NOT EXISTS privacy_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org varchar NOT NULL, owner varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 run_id varchar NOT NULL UNIQUE REFERENCES scenario_runs(id) ON DELETE CASCADE,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','scheduled','held')),
 created_at timestamptz NOT NULL DEFAULT now(), reviewed_at timestamptz
);
CREATE INDEX IF NOT EXISTS privacy_queue ON privacy_requests(org,state,created_at);
CREATE TABLE IF NOT EXISTS privacy_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org varchar NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('learning','assessment')),
 run_digest text NOT NULL, request_id uuid, days integer NOT NULL CHECK(days>0),
 erased_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS privacy_org_time ON privacy_receipts(org,erased_at);
CREATE INDEX IF NOT EXISTS privacy_run_scope ON scenario_runs(gateway_org_id,completed_at) WHERE status='completed';

-- Remove the identity link and sessions when account anonymization succeeds.
CREATE OR REPLACE FUNCTION unlink_anonymized_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM enterprise_identities WHERE user_id=NEW.id;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS unlink_anonymized_identity ON users;
CREATE TRIGGER unlink_anonymized_identity AFTER UPDATE OF is_anonymized ON users
 FOR EACH ROW WHEN (NEW.is_anonymized AND NOT OLD.is_anonymized)
 EXECUTE FUNCTION unlink_anonymized_identity();

-- Only purpose-bound runs are eligible. Unknown and conflicting scopes stay out.
CREATE OR REPLACE VIEW privacy_runs AS
SELECT s.id,s.gateway_org_id AS org,s.user_id AS owner,s.scenario_name,
 s.completed_at AT TIME ZONE 'UTC' AS finished,
 CASE WHEN s.review_org_id IS NOT NULL THEN 'assessment' ELSE 'learning' END AS purpose,
 r.id AS request_id,r.state,
 EXISTS (SELECT 1 FROM persona_runs p WHERE p.scenario_run_id=s.id)
 AND NOT EXISTS (SELECT 1 FROM lms_launches l WHERE l.scenario_run_id=s.id)
 AND NOT EXISTS (
   SELECT 1 FROM persona_runs p WHERE p.scenario_run_id=s.id AND (
    p.status<>'completed' OR p.completed_at IS NULL OR p.conversation_id IS NOT NULL
    OR p.mode='tavus_full' OR p.feedback_status IN ('queued','generating')
    OR coalesce(p.feedback_postprocess_status,'completed')<>'completed'
    OR EXISTS (SELECT 1 FROM agent_sessions a WHERE a.persona_run_id=p.id)
    OR EXISTS (SELECT 1 FROM lms_launches l WHERE l.persona_run_id=p.id)
    OR EXISTS (SELECT 1 FROM voice_utterances v WHERE v.persona_run_id=p.id AND v.status='processing')
    OR EXISTS (SELECT 1 FROM conversation_ledger_utterances x WHERE x.persona_run_id=p.id AND x.metadata ? 'routerTranscript')
    OR EXISTS (SELECT 1 FROM feedbacks f JOIN criteria_set_few_shot_examples e ON e.source_feedback_id=f.id WHERE f.persona_run_id=p.id)
    OR EXISTS (SELECT 1 FROM feedbacks f JOIN coach_attempts a ON a.feedback_id=f.id
      LEFT JOIN coach_tasks t ON t.attempt_id=a.id WHERE f.persona_run_id=p.id AND
      (a.owner<>s.user_id OR a.org<>s.gateway_org_id OR a.status='pending' OR t.lease_until>now() OR t.due_at>now()))
   )
 ) AS eligible
FROM scenario_runs s LEFT JOIN privacy_requests r ON r.run_id=s.id
WHERE s.status='completed' AND s.completed_at IS NOT NULL AND s.gateway_org_id IS NOT NULL AND s.user_id IS NOT NULL
 AND (r.id IS NULL OR (r.org=s.gateway_org_id AND r.owner=s.user_id))
 AND (s.scenario_snapshot->'_organizationOverride'->>'organizationId' IS NULL
   OR s.scenario_snapshot->'_organizationOverride'->>'organizationId'=s.gateway_org_id)
 AND ((s.review_org_id=s.gateway_org_id AND s.competency_binding IS NULL)
   OR (s.review_org_id IS NULL AND s.competency_binding->>'org'=s.gateway_org_id AND s.competency_binding->>'scenario'=s.scenario_id));
COMMIT;
