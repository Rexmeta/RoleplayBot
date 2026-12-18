BEGIN;
ALTER TABLE scenario_runs ADD COLUMN IF NOT EXISTS gateway_org_id varchar REFERENCES organizations(id) ON DELETE SET NULL;
ALTER TABLE coach_gateway_usage DROP CONSTRAINT IF EXISTS coach_gateway_usage_feature_check;
ALTER TABLE coach_gateway_usage ADD CONSTRAINT coach_gateway_usage_feature_check
 CHECK (feature IN ('replay','evaluation','conversation','feedback'));
COMMIT;
