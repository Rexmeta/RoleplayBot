BEGIN;
CREATE TABLE IF NOT EXISTS coach_gateway_usage (
 id varchar PRIMARY KEY, org varchar NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 feature varchar NOT NULL, model varchar NOT NULL, destination varchar NOT NULL,
 state varchar NOT NULL DEFAULT 'pending', started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 masked integer NOT NULL, input_tokens integer, output_tokens integer, cost_usd numeric(20,9),
 CHECK (feature IN ('replay','evaluation')),
 CHECK (destination IN ('internal','external')),
 CHECK (state IN ('pending','success','failed'))
);
CREATE INDEX IF NOT EXISTS coach_gateway_org_time ON coach_gateway_usage(org,started_at);
COMMIT;
