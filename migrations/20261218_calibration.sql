BEGIN;
CREATE TABLE IF NOT EXISTS assessment_ratings (
 feedback_id varchar NOT NULL REFERENCES feedbacks(id) ON DELETE CASCADE,
 reviewer varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 revision text NOT NULL,
 ratings jsonb NOT NULL CHECK(jsonb_typeof(ratings)='array'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(feedback_id,revision,reviewer)
);
CREATE TABLE IF NOT EXISTS assessment_repeats (
 feedback_id varchar NOT NULL REFERENCES feedbacks(id) ON DELETE CASCADE,
 revision text NOT NULL,
 slot smallint NOT NULL CHECK(slot IN (1,2)),
 actor varchar NOT NULL REFERENCES users(id),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','done','failed')),
 ratings jsonb,
 started_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(feedback_id,revision,slot),
 CHECK((state='done')=(ratings IS NOT NULL))
);
COMMIT;
