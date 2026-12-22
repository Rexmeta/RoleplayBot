import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";

/**
 * Exact set of realtime model values that the migration considers valid/already-migrated.
 * Any value NOT in this set will be rewritten to 'gemini-3.1-flash-live-preview'.
 * This constant is the single source of truth consumed by both the migration SQL
 * and the regression tests in tests/server/realtimeModelValidation.test.ts.
 */
export const REALTIME_MODEL_MIGRATION_ALLOWLIST: ReadonlySet<string> = new Set([
  'gemini-3.1-flash-live-preview',
  'gpt-4o-realtime-preview',
  'gpt-4o-mini-realtime-preview',
]);


const migrationSQL = `
-- 1. Users 테이블
CREATE TABLE IF NOT EXISTS "users" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "email" varchar NOT NULL,
  "password" varchar NOT NULL,
  "name" varchar NOT NULL,
  "role" varchar DEFAULT 'user' NOT NULL,
  "profile_image" varchar,
  "tier" varchar DEFAULT 'bronze' NOT NULL,
  "preferred_language" varchar DEFAULT 'ko' NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "last_login_at" timestamp,
  "company_id" varchar,
  "organization_id" varchar,
  "assigned_company_id" varchar,
  "assigned_organization_id" varchar,
  "assigned_category_id" varchar,
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now(),
  CONSTRAINT "users_email_unique" UNIQUE("email")
);

-- 기존 users 테이블에 preferred_language 컬럼이 없으면 추가
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'users' AND column_name = 'preferred_language'
  ) THEN
    ALTER TABLE "users" ADD COLUMN "preferred_language" varchar DEFAULT 'ko' NOT NULL;
  END IF;
END $$;

-- 2. Categories
CREATE TABLE IF NOT EXISTS "categories" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar NOT NULL,
  "description" text,
  "order" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT "categories_name_unique" UNIQUE("name")
);

-- 3. Sessions
CREATE TABLE IF NOT EXISTS "sessions" (
  "sid" varchar PRIMARY KEY NOT NULL,
  "sess" jsonb NOT NULL,
  "expire" timestamp NOT NULL
);

-- 4. System Settings
CREATE TABLE IF NOT EXISTS "system_settings" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "category" varchar NOT NULL,
  "key" varchar NOT NULL,
  "value" text NOT NULL,
  "description" text,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_by" varchar
);

-- 5. Conversations
CREATE TABLE IF NOT EXISTS "conversations" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" varchar,
  "scenario_id" text NOT NULL,
  "persona_id" text,
  "persona_snapshot" jsonb,
  "scenario_name" text NOT NULL,
  "messages" jsonb NOT NULL,
  "turn_count" integer DEFAULT 0 NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "completed_at" timestamp,
  "conversation_type" text DEFAULT 'single' NOT NULL,
  "current_phase" integer DEFAULT 1,
  "total_phases" integer DEFAULT 1,
  "persona_selections" jsonb,
  "strategy_choices" jsonb,
  "sequence_analysis" jsonb,
  "strategy_reflection" text,
  "conversation_order" jsonb,
  "mode" text DEFAULT 'text' NOT NULL,
  "difficulty" integer DEFAULT 2 NOT NULL
);

-- 6. Scenario Runs
CREATE TABLE IF NOT EXISTS "scenario_runs" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" varchar NOT NULL,
  "scenario_id" text NOT NULL,
  "scenario_name" text NOT NULL,
  "attempt_number" integer NOT NULL,
  "status" text DEFAULT 'in_progress' NOT NULL,
  "total_score" integer,
  "difficulty" integer DEFAULT 2 NOT NULL,
  "mode" text DEFAULT 'text' NOT NULL,
  "conversation_order" jsonb,
  "persona_selections" jsonb,
  "strategy_choices" jsonb,
  "sequence_analysis" jsonb,
  "strategy_reflection" text,
  "started_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "completed_at" timestamp
);

-- 7. Persona Runs
CREATE TABLE IF NOT EXISTS "persona_runs" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "scenario_run_id" varchar NOT NULL,
  "conversation_id" varchar,
  "persona_id" text NOT NULL,
  "persona_name" text,
  "persona_snapshot" jsonb,
  "mbti_type" text,
  "phase" integer,
  "status" text DEFAULT 'active' NOT NULL,
  "turn_count" integer DEFAULT 0 NOT NULL,
  "score" integer,
  "mode" text DEFAULT 'text' NOT NULL,
  "difficulty" integer DEFAULT 2 NOT NULL,
  "started_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "actual_started_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "completed_at" timestamp
);

-- 8. Feedbacks
CREATE TABLE IF NOT EXISTS "feedbacks" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "conversation_id" varchar,
  "persona_run_id" varchar,
  "overall_score" integer NOT NULL,
  "scores" jsonb NOT NULL,
  "detailed_feedback" jsonb NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 9. Chat Messages
CREATE TABLE IF NOT EXISTS "chat_messages" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "persona_run_id" varchar NOT NULL,
  "turn_index" integer NOT NULL,
  "sender" text NOT NULL,
  "message" text NOT NULL,
  "emotion" text,
  "emotion_reason" text,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 10. AI Usage Logs
CREATE TABLE IF NOT EXISTS "ai_usage_logs" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "occurred_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "feature" varchar NOT NULL,
  "model" varchar NOT NULL,
  "provider" varchar NOT NULL,
  "user_id" varchar,
  "conversation_id" varchar,
  "request_id" varchar,
  "prompt_tokens" integer DEFAULT 0 NOT NULL,
  "completion_tokens" integer DEFAULT 0 NOT NULL,
  "total_tokens" integer DEFAULT 0 NOT NULL,
  "input_cost_usd" double precision DEFAULT 0 NOT NULL,
  "output_cost_usd" double precision DEFAULT 0 NOT NULL,
  "total_cost_usd" double precision DEFAULT 0 NOT NULL,
  "duration_ms" integer,
  "metadata" jsonb
);

-- 11. Evaluation Criteria Sets (평가 기준 세트)
CREATE TABLE IF NOT EXISTS "evaluation_criteria_sets" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar NOT NULL,
  "description" text,
  "is_default" boolean DEFAULT false NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "category_id" varchar,
  "created_by" varchar,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 12. Evaluation Dimensions (평가 지표)
CREATE TABLE IF NOT EXISTS "evaluation_dimensions" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "criteria_set_id" varchar NOT NULL,
  "key" varchar NOT NULL,
  "name" varchar NOT NULL,
  "description" text,
  "icon" varchar DEFAULT '📊' NOT NULL,
  "color" varchar DEFAULT 'blue' NOT NULL,
  "weight" double precision DEFAULT 1.0 NOT NULL,
  "min_score" integer DEFAULT 1 NOT NULL,
  "max_score" integer DEFAULT 5 NOT NULL,
  "scoring_rubric" jsonb,
  "display_order" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 13. Companies (회사 - 3단 계층 구조 최상위)
CREATE TABLE IF NOT EXISTS "companies" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar NOT NULL,
  "description" text,
  "logo" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT "companies_name_unique" UNIQUE("name")
);

-- 14. Organizations (조직 - 회사 하위)
CREATE TABLE IF NOT EXISTS "organizations" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" varchar NOT NULL,
  "name" varchar NOT NULL,
  "description" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 15. Operator Assignments (운영자 권한 할당 - 복합 할당)
CREATE TABLE IF NOT EXISTS "operator_assignments" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" varchar NOT NULL,
  "company_id" varchar,
  "organization_id" varchar,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 16. Scenarios (시나리오)
CREATE TABLE IF NOT EXISTS "scenarios" (
  "id" varchar PRIMARY KEY NOT NULL,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "source_locale" varchar(10) DEFAULT 'ko' NOT NULL,
  "difficulty" integer DEFAULT 4 NOT NULL,
  "estimated_time" text,
  "skills" text[],
  "category_id" varchar,
  "image" text,
  "image_prompt" text,
  "intro_video_url" text,
  "video_prompt" text,
  "objective_type" text,
  "context" jsonb,
  "objectives" text[],
  "success_criteria" jsonb,
  "personas" jsonb,
  "recommended_flow" text[],
  "evaluation_criteria_set_id" varchar,
  "is_demo" boolean DEFAULT false NOT NULL,
  "is_deleted" boolean DEFAULT false NOT NULL,
  "deleted_at" timestamp,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 17. MBTI Personas (MBTI 페르소나)
CREATE TABLE IF NOT EXISTS "mbti_personas" (
  "id" varchar PRIMARY KEY NOT NULL,
  "mbti" varchar NOT NULL,
  "gender" varchar,
  "personality_traits" text[],
  "communication_style" text,
  "motivation" text,
  "fears" text[],
  "background" jsonb,
  "communication_patterns" jsonb,
  "voice" jsonb,
  "images" jsonb,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 18. Supported Languages (지원 언어)
CREATE TABLE IF NOT EXISTS "supported_languages" (
  "code" varchar(10) PRIMARY KEY NOT NULL,
  "name" varchar NOT NULL,
  "native_name" varchar NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "is_default" boolean DEFAULT false NOT NULL,
  "display_order" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 19. Scenario Translations (시나리오 번역)
CREATE TABLE IF NOT EXISTS "scenario_translations" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "scenario_id" text NOT NULL,
  "source_locale" varchar(10) DEFAULT 'ko' NOT NULL,
  "locale" varchar(10) NOT NULL,
  "is_original" boolean DEFAULT false NOT NULL,
  "title" text NOT NULL,
  "description" text,
  "situation" text,
  "timeline" text,
  "stakes" text,
  "player_role" text,
  "objectives" text[],
  "success_criteria_optimal" text,
  "success_criteria_good" text,
  "success_criteria_acceptable" text,
  "success_criteria_failure" text,
  "skills" text[],
  "persona_contexts" jsonb,
  "is_machine_translated" boolean DEFAULT false NOT NULL,
  "is_reviewed" boolean DEFAULT false NOT NULL,
  "reviewed_by" varchar,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 20. Persona Translations (페르소나 번역)
CREATE TABLE IF NOT EXISTS "persona_translations" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "persona_id" text NOT NULL,
  "source_locale" varchar(10) DEFAULT 'ko' NOT NULL,
  "locale" varchar(10) NOT NULL,
  "name" varchar NOT NULL,
  "personality_traits" text[],
  "communication_style" text,
  "motivation" text,
  "fears" text[],
  "personality_description" text,
  "education" text,
  "previous_experience" text,
  "major_projects" text[],
  "expertise" text[],
  "background" text,
  "is_machine_translated" boolean DEFAULT false NOT NULL,
  "is_reviewed" boolean DEFAULT false NOT NULL,
  "reviewed_by" varchar,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 21. Category Translations (카테고리 번역)
CREATE TABLE IF NOT EXISTS "category_translations" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "category_id" varchar NOT NULL,
  "source_locale" varchar(10) DEFAULT 'ko' NOT NULL,
  "locale" varchar(10) NOT NULL,
  "name" varchar NOT NULL,
  "description" text,
  "is_machine_translated" boolean DEFAULT false NOT NULL,
  "is_reviewed" boolean DEFAULT false NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Organization Translations (조직 번역)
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

-- 22. Evaluation Criteria Set Translations (평가 기준 세트 번역)
CREATE TABLE IF NOT EXISTS "evaluation_criteria_set_translations" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "criteria_set_id" varchar NOT NULL,
  "source_locale" varchar(10) DEFAULT 'ko' NOT NULL,
  "locale" varchar(10) NOT NULL,
  "is_original" boolean DEFAULT false NOT NULL,
  "name" varchar NOT NULL,
  "description" text,
  "is_machine_translated" boolean DEFAULT false NOT NULL,
  "is_reviewed" boolean DEFAULT false NOT NULL,
  "reviewed_by" varchar,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- 23. Evaluation Dimension Translations (평가 차원 번역)
CREATE TABLE IF NOT EXISTS "evaluation_dimension_translations" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "dimension_id" varchar NOT NULL,
  "source_locale" varchar(10) DEFAULT 'ko' NOT NULL,
  "locale" varchar(10) NOT NULL,
  "is_original" boolean DEFAULT false NOT NULL,
  "name" varchar NOT NULL,
  "description" text,
  "scoring_rubric" jsonb,
  "is_machine_translated" boolean DEFAULT false NOT NULL,
  "is_reviewed" boolean DEFAULT false NOT NULL,
  "reviewed_by" varchar,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Categories 테이블에 organization_id, is_active, updated_at 컬럼 추가 (마이그레이션)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'categories' AND column_name = 'organization_id'
  ) THEN
    ALTER TABLE "categories" ADD COLUMN "organization_id" varchar;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'categories' AND column_name = 'is_active'
  ) THEN
    ALTER TABLE "categories" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'categories' AND column_name = 'updated_at'
  ) THEN
    ALTER TABLE "categories" ADD COLUMN "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL;
  END IF;
END $$;

-- Users 테이블에 company_id, organization_id 컬럼 추가 (마이그레이션)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'users' AND column_name = 'company_id'
  ) THEN
    ALTER TABLE "users" ADD COLUMN "company_id" varchar;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'users' AND column_name = 'organization_id'
  ) THEN
    ALTER TABLE "users" ADD COLUMN "organization_id" varchar;
  END IF;
END $$;

-- categories_name_unique 제약 조건 삭제 (같은 이름이 다른 조직에 있을 수 있음)
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'categories_name_unique'
  ) THEN
    ALTER TABLE "categories" DROP CONSTRAINT "categories_name_unique";
  END IF;
END $$;

-- Companies 테이블에 code 컬럼 추가 (마이그레이션)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'companies' AND column_name = 'code'
  ) THEN
    ALTER TABLE "companies" ADD COLUMN "code" varchar(50);
    ALTER TABLE "companies" ADD CONSTRAINT "companies_code_unique" UNIQUE ("code");
  END IF;
END $$;

-- Organizations 테이블에 code 컬럼 추가 (마이그레이션)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'organizations' AND column_name = 'code'
  ) THEN
    ALTER TABLE "organizations" ADD COLUMN "code" varchar(50);
  END IF;
END $$;

-- Users 테이블에 assigned_company_id, assigned_organization_id 컬럼 추가 (마이그레이션)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'assigned_company_id'
  ) THEN
    ALTER TABLE "users" ADD COLUMN "assigned_company_id" varchar;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'assigned_organization_id'
  ) THEN
    ALTER TABLE "users" ADD COLUMN "assigned_organization_id" varchar;
  END IF;
END $$;

-- Chat Messages 테이블에 interrupted 컬럼 추가 (마이그레이션)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'chat_messages' AND column_name = 'interrupted'
  ) THEN
    ALTER TABLE "chat_messages" ADD COLUMN "interrupted" boolean DEFAULT false;
  END IF;
END $$;

-- Evaluation Dimensions 테이블에 dimension_type 컬럼 추가 (마이그레이션)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'evaluation_dimensions' AND column_name = 'dimension_type'
  ) THEN
    ALTER TABLE "evaluation_dimensions" ADD COLUMN "dimension_type" varchar DEFAULT 'standard' NOT NULL;
  END IF;
END $$;

-- 사용자 북마크 테이블 생성 (즐겨찾기)
CREATE TABLE IF NOT EXISTS "user_bookmarks" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" varchar NOT NULL,
  "scenario_id" text NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT "user_bookmarks_user_scenario_unique" UNIQUE("user_id", "scenario_id")
);
`;

const foreignKeysSQL = `
-- Foreign Keys (IF NOT EXISTS 불가능하므로 DO $$ BLOCK 사용)
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_assigned_category_id_categories_id_fk" 
    FOREIGN KEY ("assigned_category_id") REFERENCES "public"."categories"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "conversations" ADD CONSTRAINT "conversations_user_id_users_id_fk" 
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "scenario_runs" ADD CONSTRAINT "scenario_runs_user_id_users_id_fk" 
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "persona_runs" ADD CONSTRAINT "persona_runs_scenario_run_id_scenario_runs_id_fk" 
    FOREIGN KEY ("scenario_run_id") REFERENCES "public"."scenario_runs"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "persona_runs" ADD CONSTRAINT "persona_runs_conversation_id_conversations_id_fk" 
    FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "feedbacks" ADD CONSTRAINT "feedbacks_persona_run_id_persona_runs_id_fk" 
    FOREIGN KEY ("persona_run_id") REFERENCES "public"."persona_runs"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_persona_run_id_persona_runs_id_fk" 
    FOREIGN KEY ("persona_run_id") REFERENCES "public"."persona_runs"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_user_id_users_id_fk" 
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_updated_by_users_id_fk" 
    FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "evaluation_criteria_sets" ADD CONSTRAINT "evaluation_criteria_sets_category_id_fk" 
    FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "evaluation_criteria_sets" ADD CONSTRAINT "evaluation_criteria_sets_created_by_fk" 
    FOREIGN KEY ("created_by") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "evaluation_dimensions" ADD CONSTRAINT "evaluation_dimensions_criteria_set_id_fk" 
    FOREIGN KEY ("criteria_set_id") REFERENCES "public"."evaluation_criteria_sets"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Organizations FK to Companies
DO $$ BEGIN
  ALTER TABLE "organizations" ADD CONSTRAINT "organizations_company_id_companies_id_fk" 
    FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Categories FK to Organizations
DO $$ BEGIN
  ALTER TABLE "categories" ADD CONSTRAINT "categories_organization_id_organizations_id_fk" 
    FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Users FK to Companies
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_company_id_companies_id_fk" 
    FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Users FK to Organizations
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_organizations_id_fk" 
    FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Operator Assignments FK to Users
DO $$ BEGIN
  ALTER TABLE "operator_assignments" ADD CONSTRAINT "operator_assignments_user_id_users_id_fk" 
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Operator Assignments FK to Companies
DO $$ BEGIN
  ALTER TABLE "operator_assignments" ADD CONSTRAINT "operator_assignments_company_id_companies_id_fk" 
    FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Operator Assignments FK to Organizations
DO $$ BEGIN
  ALTER TABLE "operator_assignments" ADD CONSTRAINT "operator_assignments_organization_id_organizations_id_fk"
    FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Users FK to Companies (assigned_company_id)
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_assigned_company_id_companies_id_fk"
    FOREIGN KEY ("assigned_company_id") REFERENCES "public"."companies"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Users FK to Organizations (assigned_organization_id)
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_assigned_organization_id_organizations_id_fk"
    FOREIGN KEY ("assigned_organization_id") REFERENCES "public"."organizations"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Scenarios FK to Categories
DO $$ BEGIN
  ALTER TABLE "scenarios" ADD CONSTRAINT "scenarios_category_id_categories_id_fk"
    FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- User Bookmarks FK to Users
DO $$ BEGIN
  ALTER TABLE "user_bookmarks" ADD CONSTRAINT "user_bookmarks_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Scenario Translations FK
DO $$ BEGIN
  ALTER TABLE "scenario_translations" ADD CONSTRAINT "scenario_translations_source_locale_fk"
    FOREIGN KEY ("source_locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "scenario_translations" ADD CONSTRAINT "scenario_translations_locale_fk"
    FOREIGN KEY ("locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Persona Translations FK
DO $$ BEGIN
  ALTER TABLE "persona_translations" ADD CONSTRAINT "persona_translations_source_locale_fk"
    FOREIGN KEY ("source_locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "persona_translations" ADD CONSTRAINT "persona_translations_locale_fk"
    FOREIGN KEY ("locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Category Translations FK
DO $$ BEGIN
  ALTER TABLE "category_translations" ADD CONSTRAINT "category_translations_category_id_fk"
    FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "category_translations" ADD CONSTRAINT "category_translations_source_locale_fk"
    FOREIGN KEY ("source_locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "category_translations" ADD CONSTRAINT "category_translations_locale_fk"
    FOREIGN KEY ("locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Organization Translations FK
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

-- Evaluation Criteria Set Translations FK
DO $$ BEGIN
  ALTER TABLE "evaluation_criteria_set_translations" ADD CONSTRAINT "eval_criteria_set_translations_set_id_fk"
    FOREIGN KEY ("criteria_set_id") REFERENCES "public"."evaluation_criteria_sets"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Evaluation Dimension Translations FK
DO $$ BEGIN
  ALTER TABLE "evaluation_dimension_translations" ADD CONSTRAINT "eval_dimension_translations_dimension_id_fk"
    FOREIGN KEY ("dimension_id") REFERENCES "public"."evaluation_dimensions"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Evaluation Criteria Set Translations locale FKs
DO $$ BEGIN
  ALTER TABLE "evaluation_criteria_set_translations" ADD CONSTRAINT "eval_criteria_set_translations_source_locale_fk"
    FOREIGN KEY ("source_locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "evaluation_criteria_set_translations" ADD CONSTRAINT "eval_criteria_set_translations_locale_fk"
    FOREIGN KEY ("locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Evaluation Dimension Translations locale FKs
DO $$ BEGIN
  ALTER TABLE "evaluation_dimension_translations" ADD CONSTRAINT "eval_dimension_translations_source_locale_fk"
    FOREIGN KEY ("source_locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "evaluation_dimension_translations" ADD CONSTRAINT "eval_dimension_translations_locale_fk"
    FOREIGN KEY ("locale") REFERENCES "public"."supported_languages"("code");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Scenario Translations reviewed_by FK
DO $$ BEGIN
  ALTER TABLE "scenario_translations" ADD CONSTRAINT "scenario_translations_reviewed_by_fk"
    FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Persona Translations reviewed_by FK
DO $$ BEGIN
  ALTER TABLE "persona_translations" ADD CONSTRAINT "persona_translations_reviewed_by_fk"
    FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Evaluation Criteria Set Translations reviewed_by FK
DO $$ BEGIN
  ALTER TABLE "evaluation_criteria_set_translations" ADD CONSTRAINT "eval_criteria_set_translations_reviewed_by_fk"
    FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Evaluation Dimension Translations reviewed_by FK
DO $$ BEGIN
  ALTER TABLE "evaluation_dimension_translations" ADD CONSTRAINT "eval_dimension_translations_reviewed_by_fk"
    FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
`;

const indexesSQL = `
-- Indexes (IF NOT EXISTS 사용)
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "sessions" USING btree ("expire");
CREATE INDEX IF NOT EXISTS "idx_system_settings_category" ON "system_settings" USING btree ("category");
CREATE INDEX IF NOT EXISTS "idx_system_settings_key" ON "system_settings" USING btree ("key");
CREATE INDEX IF NOT EXISTS "idx_feedbacks_conversation_id" ON "feedbacks" USING btree ("conversation_id");
CREATE INDEX IF NOT EXISTS "idx_feedbacks_persona_run_id" ON "feedbacks" USING btree ("persona_run_id");
CREATE INDEX IF NOT EXISTS "idx_persona_runs_scenario_run_id" ON "persona_runs" USING btree ("scenario_run_id");
CREATE INDEX IF NOT EXISTS "idx_persona_runs_persona_id" ON "persona_runs" USING btree ("persona_id");
CREATE INDEX IF NOT EXISTS "idx_persona_runs_conversation_id" ON "persona_runs" USING btree ("conversation_id");
CREATE INDEX IF NOT EXISTS "idx_scenario_runs_user_id" ON "scenario_runs" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "idx_scenario_runs_scenario_id" ON "scenario_runs" USING btree ("scenario_id");
CREATE INDEX IF NOT EXISTS "idx_chat_messages_persona_run_id" ON "chat_messages" USING btree ("persona_run_id");
CREATE INDEX IF NOT EXISTS "idx_ai_usage_logs_occurred_at" ON "ai_usage_logs" USING btree ("occurred_at");
CREATE INDEX IF NOT EXISTS "idx_ai_usage_logs_feature" ON "ai_usage_logs" USING btree ("feature");
CREATE INDEX IF NOT EXISTS "idx_ai_usage_logs_user_id" ON "ai_usage_logs" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "idx_ai_usage_logs_model" ON "ai_usage_logs" USING btree ("model");
CREATE INDEX IF NOT EXISTS "idx_criteria_sets_category" ON "evaluation_criteria_sets" USING btree ("category_id");
CREATE INDEX IF NOT EXISTS "idx_criteria_sets_default" ON "evaluation_criteria_sets" USING btree ("is_default");
CREATE INDEX IF NOT EXISTS "idx_dimensions_criteria_set" ON "evaluation_dimensions" USING btree ("criteria_set_id");
CREATE INDEX IF NOT EXISTS "idx_dimensions_key" ON "evaluation_dimensions" USING btree ("key");

-- 3단 계층 구조 인덱스
CREATE INDEX IF NOT EXISTS "idx_organizations_company_id" ON "organizations" USING btree ("company_id");
CREATE INDEX IF NOT EXISTS "idx_categories_organization_id" ON "categories" USING btree ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_users_company_id" ON "users" USING btree ("company_id");
CREATE INDEX IF NOT EXISTS "idx_users_organization_id" ON "users" USING btree ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_operator_assignments_user_id" ON "operator_assignments" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "idx_operator_assignments_company_id" ON "operator_assignments" USING btree ("company_id");
CREATE INDEX IF NOT EXISTS "idx_operator_assignments_organization_id" ON "operator_assignments" USING btree ("organization_id");

-- 시나리오 및 번역 인덱스
CREATE INDEX IF NOT EXISTS "idx_scenarios_category_id" ON "scenarios" USING btree ("category_id");
CREATE INDEX IF NOT EXISTS "idx_scenarios_difficulty" ON "scenarios" USING btree ("difficulty");
CREATE INDEX IF NOT EXISTS "idx_scenarios_is_deleted" ON "scenarios" USING btree ("is_deleted");
CREATE INDEX IF NOT EXISTS "idx_scenario_translations_scenario_id" ON "scenario_translations" USING btree ("scenario_id");
CREATE INDEX IF NOT EXISTS "idx_scenario_translations_locale" ON "scenario_translations" USING btree ("locale");
CREATE INDEX IF NOT EXISTS "idx_persona_translations_persona_id" ON "persona_translations" USING btree ("persona_id");
CREATE INDEX IF NOT EXISTS "idx_persona_translations_locale" ON "persona_translations" USING btree ("locale");
CREATE INDEX IF NOT EXISTS "idx_category_translations_category_id" ON "category_translations" USING btree ("category_id");
CREATE INDEX IF NOT EXISTS "idx_category_translations_locale" ON "category_translations" USING btree ("locale");
CREATE INDEX IF NOT EXISTS "idx_criteria_set_translations_set_id" ON "evaluation_criteria_set_translations" USING btree ("criteria_set_id");
CREATE INDEX IF NOT EXISTS "idx_criteria_set_translations_locale" ON "evaluation_criteria_set_translations" USING btree ("locale");
CREATE INDEX IF NOT EXISTS "idx_dimension_translations_dimension_id" ON "evaluation_dimension_translations" USING btree ("dimension_id");
CREATE INDEX IF NOT EXISTS "idx_dimension_translations_locale" ON "evaluation_dimension_translations" USING btree ("locale");

CREATE UNIQUE INDEX IF NOT EXISTS "idx_organization_translations_org_locale" ON "organization_translations" USING btree ("organization_id","locale");

-- 사용자 북마크 인덱스
CREATE INDEX IF NOT EXISTS "idx_user_bookmarks_user_id" ON "user_bookmarks" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "idx_user_bookmarks_scenario_id" ON "user_bookmarks" USING btree ("scenario_id");
`;

// 지원 언어 시딩 SQL
const seedSupportedLanguagesSQL = `
INSERT INTO "supported_languages" ("code", "name", "native_name", "is_active", "is_default", "display_order")
VALUES
  ('ko', 'Korean', '한국어', true, true, 0),
  ('en', 'English', 'English', true, false, 1),
  ('ja', 'Japanese', '日本語', true, false, 2),
  ('zh', 'Chinese (Simplified)', '简体中文', true, false, 3)
ON CONFLICT ("code") DO NOTHING;
`;

// 기본 평가 기준 세트 시딩 SQL
const seedDefaultEvaluationCriteriaSQL = `
-- 기본 평가 기준 세트 (없으면 생성)
INSERT INTO "evaluation_criteria_sets" ("id", "name", "description", "is_default", "is_active", "category_id", "created_by", "created_at", "updated_at")
SELECT 
  'default-criteria-set',
  '기본 커뮤니케이션 평가 기준',
  'ComOn Check 연구 기반 5점 척도 평가 기준. 명확성/논리성, 경청/공감, 적절성/적응력, 설득력/영향력, 전략적 커뮤니케이션 5개 차원으로 구성됩니다.',
  true,
  true,
  NULL,
  NULL,
  NOW(),
  NOW()
WHERE NOT EXISTS (SELECT 1 FROM "evaluation_criteria_sets" WHERE "id" = 'default-criteria-set');

-- 기본 평가 차원들 (없으면 생성)
INSERT INTO "evaluation_dimensions" ("id", "criteria_set_id", "key", "name", "description", "weight", "min_score", "max_score", "icon", "color", "display_order", "is_active", "scoring_rubric", "created_at")
SELECT 
  'dim-clarity-logic',
  'default-criteria-set',
  'clarityLogic',
  '명확성과 논리성',
  '메시지의 명확한 전달과 논리적인 구조로 효과적으로 의사를 표현하는 능력',
  1.0,
  1,
  10,
  'fa-solid fa-bullseye',
  'blue',
  1,
  true,
  '[{"score":5,"label":"탁월","description":"매우 명확하고 논리적인 커뮤니케이션"},{"score":4,"label":"우수","description":"명확하고 논리적인 커뮤니케이션"},{"score":3,"label":"보통","description":"기본적인 명확성과 논리성"},{"score":2,"label":"개선필요","description":"명확성이나 논리성이 부족"},{"score":1,"label":"미흡","description":"불명확하고 비논리적인 커뮤니케이션"}]',
  NOW()
WHERE NOT EXISTS (SELECT 1 FROM "evaluation_dimensions" WHERE "id" = 'dim-clarity-logic');

INSERT INTO "evaluation_dimensions" ("id", "criteria_set_id", "key", "name", "description", "weight", "min_score", "max_score", "icon", "color", "display_order", "is_active", "scoring_rubric", "created_at")
SELECT 
  'dim-listening-empathy',
  'default-criteria-set',
  'listeningEmpathy',
  '경청과 공감',
  '상대방의 말을 주의 깊게 듣고 감정을 이해하며 적절히 반응하는 능력',
  1.0,
  1,
  10,
  'fa-solid fa-heart',
  'pink',
  2,
  true,
  '[{"score":5,"label":"탁월","description":"깊은 경청과 공감 능력"},{"score":4,"label":"우수","description":"우수한 경청과 공감"},{"score":3,"label":"보통","description":"기본적인 경청과 공감"},{"score":2,"label":"개선필요","description":"경청이나 공감이 부족"},{"score":1,"label":"미흡","description":"경청과 공감이 미흡"}]',
  NOW()
WHERE NOT EXISTS (SELECT 1 FROM "evaluation_dimensions" WHERE "id" = 'dim-listening-empathy');

INSERT INTO "evaluation_dimensions" ("id", "criteria_set_id", "key", "name", "description", "weight", "min_score", "max_score", "icon", "color", "display_order", "is_active", "scoring_rubric", "created_at")
SELECT 
  'dim-appropriateness',
  'default-criteria-set',
  'appropriatenessAdaptability',
  '적절성과 적응력',
  '상황과 맥락에 맞게 커뮤니케이션 스타일을 조절하고 적절하게 대응하는 능력',
  1.0,
  1,
  10,
  'fa-solid fa-arrows-rotate',
  'green',
  3,
  true,
  '[{"score":5,"label":"탁월","description":"뛰어난 상황 적응력"},{"score":4,"label":"우수","description":"우수한 상황 대응"},{"score":3,"label":"보통","description":"기본적인 상황 대응"},{"score":2,"label":"개선필요","description":"상황 대응이 미숙"},{"score":1,"label":"미흡","description":"상황 파악이 미흡"}]',
  NOW()
WHERE NOT EXISTS (SELECT 1 FROM "evaluation_dimensions" WHERE "id" = 'dim-appropriateness');

INSERT INTO "evaluation_dimensions" ("id", "criteria_set_id", "key", "name", "description", "weight", "min_score", "max_score", "icon", "color", "display_order", "is_active", "scoring_rubric", "created_at")
SELECT 
  'dim-persuasiveness',
  'default-criteria-set',
  'persuasivenessImpact',
  '설득력과 영향력',
  '상대방을 효과적으로 설득하고 원하는 방향으로 영향력을 발휘하는 능력',
  1.0,
  1,
  10,
  'fa-solid fa-chart-line',
  'orange',
  4,
  true,
  '[{"score":5,"label":"탁월","description":"탁월한 설득력과 영향력"},{"score":4,"label":"우수","description":"우수한 설득력"},{"score":3,"label":"보통","description":"기본적인 설득력"},{"score":2,"label":"개선필요","description":"설득력이 부족"},{"score":1,"label":"미흡","description":"설득력이 미흡"}]',
  NOW()
WHERE NOT EXISTS (SELECT 1 FROM "evaluation_dimensions" WHERE "id" = 'dim-persuasiveness');

INSERT INTO "evaluation_dimensions" ("id", "criteria_set_id", "key", "name", "description", "weight", "min_score", "max_score", "icon", "color", "display_order", "is_active", "scoring_rubric", "created_at")
SELECT 
  'dim-strategic-comm',
  'default-criteria-set',
  'strategicCommunication',
  '전략적 커뮤니케이션',
  '목표 달성을 위해 체계적이고 전략적으로 대화를 이끌어가는 능력',
  1.0,
  1,
  10,
  'fa-solid fa-chess',
  'purple',
  5,
  true,
  '[{"score":5,"label":"탁월","description":"탁월한 전략적 대화 능력"},{"score":4,"label":"우수","description":"우수한 전략적 접근"},{"score":3,"label":"보통","description":"기본적인 전략적 대화"},{"score":2,"label":"개선필요","description":"전략적 접근이 부족"},{"score":1,"label":"미흡","description":"전략적 사고가 미흡"}]',
  NOW()
WHERE NOT EXISTS (SELECT 1 FROM "evaluation_dimensions" WHERE "id" = 'dim-strategic-comm');
`;

function buildPoolConfig(url: string): import('pg').PoolConfig {
  const disableSsl = url.includes('sslmode=disable');

  return {
    connectionString: url,
    ssl: disableSsl ? false : { rejectUnauthorized: false },
  };
}

/** Run a query with a per-statement timeout to prevent migrations from hanging. */
async function queryWithTimeout(
  client: import('pg').PoolClient,
  label: string,
  queryText: string,
  timeoutMs = 30_000,
): Promise<void> {
  await client.query(`SET statement_timeout = ${timeoutMs}`);
  try {
    await client.query(queryText);
    console.log(`✅ ${label}`);
  } catch (err) {
    console.error(`❌ ${label} failed:`, err);
    throw err;
  } finally {
    await client.query('SET statement_timeout = 0');
  }
}

export async function runMigrations(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    console.log('⚠️ DATABASE_URL not set, skipping migrations');
    return;
  }

  const pool = new Pool({
    ...buildPoolConfig(databaseUrl),
    connectionTimeoutMillis: 10000,
  });

  try {
    console.log('🔄 Running database migrations...');

    const client = await pool.connect();

    try {
      // 테이블 생성
      await queryWithTimeout(client, 'Tables created/verified', migrationSQL);

      // Critical columns patch: ensure users table has all required columns
      // even if the main migration failed partway through on a previous run.
      // Each ALTER TABLE runs independently so one failure doesn't block others.
      const criticalColumnPatches = [
        { table: 'users', column: 'preferred_language', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='preferred_language') THEN ALTER TABLE "users" ADD COLUMN "preferred_language" varchar DEFAULT 'ko' NOT NULL; END IF; END $$;` },
        { table: 'users', column: 'company_id', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='company_id') THEN ALTER TABLE "users" ADD COLUMN "company_id" varchar; END IF; END $$;` },
        { table: 'users', column: 'organization_id', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='organization_id') THEN ALTER TABLE "users" ADD COLUMN "organization_id" varchar; END IF; END $$;` },
        { table: 'users', column: 'assigned_company_id', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='assigned_company_id') THEN ALTER TABLE "users" ADD COLUMN "assigned_company_id" varchar; END IF; END $$;` },
        { table: 'users', column: 'assigned_organization_id', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='assigned_organization_id') THEN ALTER TABLE "users" ADD COLUMN "assigned_organization_id" varchar; END IF; END $$;` },
        { table: 'scenarios', column: 'is_deleted', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='is_deleted') THEN ALTER TABLE "scenarios" ADD COLUMN "is_deleted" boolean DEFAULT false NOT NULL; END IF; END $$;` },
        { table: 'scenarios', column: 'deleted_at', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='deleted_at') THEN ALTER TABLE "scenarios" ADD COLUMN "deleted_at" timestamp; END IF; END $$;` },
        { table: 'scenarios', column: 'source_locale', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='source_locale') THEN ALTER TABLE "scenarios" ADD COLUMN "source_locale" varchar(10) DEFAULT 'ko' NOT NULL; END IF; END $$;` },
        { table: 'scenarios', column: 'is_external_public', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='is_external_public') THEN ALTER TABLE "scenarios" ADD COLUMN "is_external_public" boolean DEFAULT false NOT NULL; END IF; END $$;` },
        { table: 'scenarios', column: 'is_demo', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='is_demo') THEN ALTER TABLE "scenarios" ADD COLUMN "is_demo" boolean DEFAULT false NOT NULL; END IF; END $$;` },
        { table: 'scenarios', column: 'evaluation_criteria_set_id', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='evaluation_criteria_set_id') THEN ALTER TABLE "scenarios" ADD COLUMN "evaluation_criteria_set_id" varchar; END IF; END $$;` },
        { table: 'evaluation_dimensions', column: 'dimension_type', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='evaluation_dimensions' AND column_name='dimension_type') THEN ALTER TABLE "evaluation_dimensions" ADD COLUMN "dimension_type" varchar DEFAULT 'standard' NOT NULL; END IF; END $$;` },
        { table: 'user_personas', column: 'expressions', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='user_personas' AND column_name='expressions') THEN ALTER TABLE "user_personas" ADD COLUMN "expressions" jsonb; END IF; END $$;` },
        { table: 'user_personas', column: 'gender', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='user_personas' AND column_name='gender') THEN ALTER TABLE "user_personas" ADD COLUMN "gender" varchar; END IF; END $$;` },
      ];

      criticalColumnPatches.push(
        { table: 'scenarios', column: 'target_duration_minutes', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='target_duration_minutes') THEN ALTER TABLE "scenarios" ADD COLUMN "target_duration_minutes" integer NOT NULL DEFAULT 7; END IF; END $$;` },
        { table: 'scenarios', column: 'target_turns', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='target_turns') THEN ALTER TABLE "scenarios" ADD COLUMN "target_turns" integer NOT NULL DEFAULT 10; END IF; END $$;` },
        { table: 'scenarios', column: 'min_valid_turns', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='min_valid_turns') THEN ALTER TABLE "scenarios" ADD COLUMN "min_valid_turns" integer NOT NULL DEFAULT 4; END IF; END $$;` },
        { table: 'scenarios', column: 'persona_switch_mode', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='persona_switch_mode') THEN ALTER TABLE "scenarios" ADD COLUMN "persona_switch_mode" varchar; END IF; END $$;` },
        { table: 'scenarios', column: 'simulation_harness', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='simulation_harness') THEN ALTER TABLE "scenarios" ADD COLUMN "simulation_harness" jsonb; END IF; END $$;` },
        { table: 'feedbacks', column: 'confidence', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='feedbacks' AND column_name='confidence') THEN ALTER TABLE "feedbacks" ADD COLUMN "confidence" double precision; END IF; END $$;` },
        { table: 'feedbacks', column: 'report_status', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='feedbacks' AND column_name='report_status') THEN ALTER TABLE "feedbacks" ADD COLUMN "report_status" varchar; END IF; END $$;` },
        { table: 'feedbacks', column: 'overall_score_nullable', sql: `DO $$ BEGIN ALTER TABLE "feedbacks" ALTER COLUMN "overall_score" DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;` },
        { table: 'feedbacks', column: 'rubric_snapshot', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='feedbacks' AND column_name='rubric_snapshot') THEN ALTER TABLE "feedbacks" ADD COLUMN "rubric_snapshot" jsonb; END IF; END $$;` },
        { table: 'feedbacks', column: 'conversation_snapshot', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='feedbacks' AND column_name='conversation_snapshot') THEN ALTER TABLE "feedbacks" ADD COLUMN "conversation_snapshot" jsonb; END IF; END $$;` },
        { table: 'feedbacks', column: 'evaluation_prompt_snapshot', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='feedbacks' AND column_name='evaluation_prompt_snapshot') THEN ALTER TABLE "feedbacks" ADD COLUMN "evaluation_prompt_snapshot" jsonb; END IF; END $$;` },
        { table: 'feedbacks', column: 'model_snapshot', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='feedbacks' AND column_name='model_snapshot') THEN ALTER TABLE "feedbacks" ADD COLUMN "model_snapshot" jsonb; END IF; END $$;` },
        { table: 'feedbacks', column: 'criteria_set_version', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='feedbacks' AND column_name='criteria_set_version') THEN ALTER TABLE "feedbacks" ADD COLUMN "criteria_set_version" integer; END IF; END $$;` },
        { table: 'evaluation_criteria_sets', column: 'status', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='evaluation_criteria_sets' AND column_name='status') THEN ALTER TABLE "evaluation_criteria_sets" ADD COLUMN "status" varchar DEFAULT 'draft' NOT NULL; END IF; END $$;` },
        { table: 'evaluation_criteria_sets', column: 'approved_by', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='evaluation_criteria_sets' AND column_name='approved_by') THEN ALTER TABLE "evaluation_criteria_sets" ADD COLUMN "approved_by" varchar; END IF; END $$;` },
        { table: 'evaluation_criteria_sets', column: 'approved_at', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='evaluation_criteria_sets' AND column_name='approved_at') THEN ALTER TABLE "evaluation_criteria_sets" ADD COLUMN "approved_at" timestamp; END IF; END $$;` },
        { table: 'evaluation_criteria_sets', column: 'version', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='evaluation_criteria_sets' AND column_name='version') THEN ALTER TABLE "evaluation_criteria_sets" ADD COLUMN "version" integer DEFAULT 1 NOT NULL; END IF; END $$;` },
        { table: 'evaluation_criteria_sets', column: 'parent_set_id', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='evaluation_criteria_sets' AND column_name='parent_set_id') THEN ALTER TABLE "evaluation_criteria_sets" ADD COLUMN "parent_set_id" varchar; END IF; END $$;` },
        { table: 'evaluation_criteria_sets', column: 'status_migrate_legacy', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM "evaluation_criteria_sets" WHERE "status" IN ('approved','review','archived')) THEN UPDATE "evaluation_criteria_sets" SET "status" = 'approved' WHERE "is_active" = true; END IF; END $$;` },
        // Make scenario_runs.user_id nullable so agent API sessions can create runs
        // without a fake "__agent__" user ID. agent_sessions.id is the source of truth
        // for agent-originated runs.
        { table: 'scenario_runs', column: 'user_id_nullable', sql: `DO $$ BEGIN ALTER TABLE "scenario_runs" ALTER COLUMN "user_id" DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;` },
        { table: 'scenarios', column: 'player_constraints', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='player_constraints') THEN ALTER TABLE "scenarios" ADD COLUMN "player_constraints" jsonb; END IF; END $$;` },
        { table: 'scenarios', column: 'difficulty_profile', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='difficulty_profile') THEN ALTER TABLE "scenarios" ADD COLUMN "difficulty_profile" jsonb; END IF; END $$;` },
        { table: 'scenarios', column: 'flow_graph', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='flow_graph') THEN ALTER TABLE "scenarios" ADD COLUMN "flow_graph" jsonb; END IF; END $$;` },
        { table: 'scenarios', column: 'persona_switch_rules', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='persona_switch_rules') THEN ALTER TABLE "scenarios" ADD COLUMN "persona_switch_rules" jsonb; END IF; END $$;` },
        { table: 'scenarios', column: 'evaluation_harness', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='evaluation_harness') THEN ALTER TABLE "scenarios" ADD COLUMN "evaluation_harness" jsonb; END IF; END $$;` },
        { table: 'scenarios', column: 'termination_rules', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='termination_rules') THEN ALTER TABLE "scenarios" ADD COLUMN "termination_rules" jsonb; END IF; END $$;` },
        { table: 'chat_messages', column: 'user_affect', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='chat_messages' AND column_name='user_affect') THEN ALTER TABLE "chat_messages" ADD COLUMN "user_affect" jsonb; END IF; END $$;` },

        // Columns added after the initial criticalColumnPatches batch.
        // Each entry here is the authoritative migration path for that column;
        // the schema-migration coverage test (tests/server/schemaMigrationCoverage.test.ts)
        // will fail if a new Drizzle column is not represented here or in a
        // CREATE TABLE / ADD COLUMN block in runMigrations().

        { table: 'mbti_personas', column: 'free_chat_available', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='mbti_personas' AND column_name='free_chat_available') THEN ALTER TABLE "mbti_personas" ADD COLUMN "free_chat_available" boolean NOT NULL DEFAULT false; END IF; END $$;` },
        { table: 'mbti_personas', column: 'free_chat_description', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='mbti_personas' AND column_name='free_chat_description') THEN ALTER TABLE "mbti_personas" ADD COLUMN "free_chat_description" text; END IF; END $$;` },
        { table: 'mbti_personas', column: 'videos', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='mbti_personas' AND column_name='videos') THEN ALTER TABLE "mbti_personas" ADD COLUMN "videos" jsonb; END IF; END $$;` },
        { table: 'mbti_personas', column: 'avatar_mode', sql: `ALTER TABLE "mbti_personas" ADD COLUMN IF NOT EXISTS "avatar_mode" varchar;` },
        { table: 'mbti_personas', column: 'live_avatar', sql: `ALTER TABLE "mbti_personas" ADD COLUMN IF NOT EXISTS "live_avatar" jsonb;` },
        { table: 'mbti_personas', column: 'live_avatar_seed', sql: `ALTER TABLE "mbti_personas" ADD COLUMN IF NOT EXISTS "live_avatar_seed" jsonb;` },
        { table: 'scenarios', column: 'is_public', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='is_public') THEN ALTER TABLE "scenarios" ADD COLUMN "is_public" boolean NOT NULL DEFAULT false; END IF; END $$;` },
        { table: 'evaluation_criteria_sets', column: 'owner_operator_id', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='evaluation_criteria_sets' AND column_name='owner_operator_id') THEN ALTER TABLE "evaluation_criteria_sets" ADD COLUMN "owner_operator_id" varchar; END IF; END $$;` },
        { table: 'evaluation_dimensions', column: 'evaluation_prompt', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='evaluation_dimensions' AND column_name='evaluation_prompt') THEN ALTER TABLE "evaluation_dimensions" ADD COLUMN "evaluation_prompt" text; END IF; END $$;` },
        { table: 'feedbacks', column: 'score_adjustments', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='feedbacks' AND column_name='score_adjustments') THEN ALTER TABLE "feedbacks" ADD COLUMN "score_adjustments" jsonb; END IF; END $$;` },
        { table: 'persona_runs', column: 'voice_recognition_required', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='voice_recognition_required') THEN ALTER TABLE "persona_runs" ADD COLUMN "voice_recognition_required" boolean NOT NULL DEFAULT false; END IF; END $$;` },
        { table: 'persona_runs', column: 'termination_reason', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='termination_reason') THEN ALTER TABLE "persona_runs" ADD COLUMN "termination_reason" text; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_status', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_status') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_status" varchar; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_job_started_at', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_job_started_at') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_job_started_at" timestamp; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_queued_at', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_queued_at') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_queued_at" timestamp; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_completed_at', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_completed_at') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_completed_at" timestamp; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_error', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_error') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_error" text; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_expires_at', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_expires_at') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_expires_at" timestamp; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_job_token', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_job_token') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_job_token" varchar; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_worker_token', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_worker_token') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_worker_token" varchar; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_job_payload', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_job_payload') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_job_payload" jsonb; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_postprocess_status', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_postprocess_status') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_postprocess_status" varchar; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_postprocess_started_at', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_postprocess_started_at') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_postprocess_started_at" timestamp; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_postprocess_token', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_postprocess_token') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_postprocess_token" varchar; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_postprocess_attempts', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_postprocess_attempts') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_postprocess_attempts" integer NOT NULL DEFAULT 0; END IF; END $$;` },
        { table: 'persona_runs', column: 'feedback_postprocess_next_retry_at', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='persona_runs' AND column_name='feedback_postprocess_next_retry_at') THEN ALTER TABLE "persona_runs" ADD COLUMN "feedback_postprocess_next_retry_at" timestamp; END IF; END $$;` },
        { table: 'scenarios', column: 'use_video_avatar', sql: `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenarios' AND column_name='use_video_avatar') THEN ALTER TABLE "scenarios" ADD COLUMN "use_video_avatar" boolean NOT NULL DEFAULT false; END IF; END $$;` },
        { table: 'mbti_personas', column: 'authored_by_agent', sql: `ALTER TABLE "mbti_personas" ADD COLUMN IF NOT EXISTS "authored_by_agent" jsonb;` },
        { table: 'scenarios', column: 'authored_by_agent', sql: `ALTER TABLE "scenarios" ADD COLUMN IF NOT EXISTS "authored_by_agent" jsonb;` },
        { table: 'evaluation_criteria_sets', column: 'authored_by_agent', sql: `ALTER TABLE "evaluation_criteria_sets" ADD COLUMN IF NOT EXISTS "authored_by_agent" jsonb;` },
        { table: 'scenarios', column: 'organization_id', sql: `ALTER TABLE "scenarios" ADD COLUMN IF NOT EXISTS "organization_id" varchar;` },
        { table: 'scenarios', column: 'contentx_package_id', sql: `ALTER TABLE "scenarios" ADD COLUMN IF NOT EXISTS "contentx_package_id" varchar;` },
        { table: 'scenarios', column: 'contentx_version', sql: `ALTER TABLE "scenarios" ADD COLUMN IF NOT EXISTS "contentx_version" varchar;` },
        { table: 'scenarios', column: 'contentx_scenario_key', sql: `ALTER TABLE "scenarios" ADD COLUMN IF NOT EXISTS "contentx_scenario_key" varchar;` },
        { table: 'scenarios', column: 'contentx_published_at', sql: `ALTER TABLE "scenarios" ADD COLUMN IF NOT EXISTS "contentx_published_at" timestamp;` },
        { table: 'scenarios', column: 'contentx_content_hash', sql: `ALTER TABLE "scenarios" ADD COLUMN IF NOT EXISTS "contentx_content_hash" varchar(128);` }
      );

      for (const patch of criticalColumnPatches) {
        try {
          await client.query(patch.sql);
        } catch (err) {
          console.warn(`⚠️ Failed to ensure ${patch.table}.${patch.column}:`, err);
        }
      }
      try {
        await client.query(`UPDATE "persona_runs" SET "feedback_status" = 'expired', "feedback_error" = 'legacy_generating_job_missing_deadline' WHERE "feedback_status" = 'generating' AND "feedback_expires_at" IS NULL`);
        await client.query(`DELETE FROM "feedbacks" a USING "feedbacks" b WHERE a."persona_run_id" IS NOT NULL AND a."persona_run_id" = b."persona_run_id" AND (a."created_at", a."id") > (b."created_at", b."id")`);
        await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS "idx_feedbacks_persona_run_id_unique" ON "feedbacks" ("persona_run_id")`);
      } catch (err) {
        console.error('❌ Failed to ensure unique feedback persona_run index:', err);
        throw err;
      }
      console.log('✅ Critical column patches verified');

      // These constraints are correctness boundaries for immutable imports.
      // Unlike optional compatibility patches, startup must fail if they cannot
      // be installed; otherwise concurrent retries could create duplicates.
      await client.query(`
        DO $$ BEGIN
          ALTER TABLE "scenarios"
            ADD CONSTRAINT "scenarios_organization_id_organizations_id_fk"
            FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
        CREATE INDEX IF NOT EXISTS "idx_scenarios_contentx_lookup"
          ON "scenarios" ("organization_id", "contentx_package_id", "contentx_version");
        CREATE UNIQUE INDEX IF NOT EXISTS "uniq_scenarios_contentx_identity"
          ON "scenarios" ("organization_id", "contentx_package_id", "contentx_version", "contentx_scenario_key");
      `);

      // Persona X 사용자 장면 테이블 생성
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "persona_user_scenes" (
            "id" varchar(36) PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "creator_id" varchar(36) NOT NULL,
            "title" text NOT NULL,
            "description" text NOT NULL DEFAULT '',
            "setting" text NOT NULL DEFAULT '',
            "mood" text NOT NULL DEFAULT '',
            "opening_line" text NOT NULL DEFAULT '',
            "genre" text NOT NULL DEFAULT '일상',
            "tags" text[] DEFAULT '{}',
            "is_public" boolean NOT NULL DEFAULT false,
            "use_count" integer NOT NULL DEFAULT 0,
            "created_at" timestamp NOT NULL DEFAULT now(),
            "updated_at" timestamp NOT NULL DEFAULT now()
          )
        `);
        console.log('✅ persona_user_scenes table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create persona_user_scenes table:', err);
      }

      // Foreign Keys 추가
      await queryWithTimeout(client, 'Foreign keys created/verified', foreignKeysSQL);

      // feedbacks.conversation_id FK 제약 조건 제거 (레거시 컬럼, nullable로 유지)
      try {
        await client.query(`ALTER TABLE feedbacks DROP CONSTRAINT IF EXISTS feedbacks_conversation_id_conversations_id_fk`);
        console.log('✅ Dropped legacy feedbacks FK constraint (if existed)');
      } catch (err) {
        console.warn('⚠️ Failed to drop feedbacks FK constraint:', err);
      }

      // Indexes 추가
      await queryWithTimeout(client, 'Indexes created/verified', indexesSQL);

      // 지원 언어 시딩 (ko, en, ja, zh)
      await queryWithTimeout(client, 'Supported languages seeded', seedSupportedLanguagesSQL);

      // 기본 평가 기준 시딩
      await queryWithTimeout(client, 'Default evaluation criteria seeded', seedDefaultEvaluationCriteriaSQL);

      // 모든 평가 차원 max_score 5→10 업데이트 (10점 척도 전환)
      try {
        await client.query(`
          UPDATE evaluation_dimensions
          SET max_score = 10
          WHERE max_score = 5
        `);
        console.log('✅ Default evaluation dimensions max_score updated to 10');
      } catch (err) {
        console.warn('⚠️ Failed to update evaluation_dimensions max_score:', err);
      }

      // simulation_state column on persona_runs
      try {
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name='persona_runs' AND column_name='simulation_state'
            ) THEN
              ALTER TABLE persona_runs ADD COLUMN simulation_state jsonb;
            END IF;
          END $$;
        `);
        console.log('✅ persona_runs.simulation_state column ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add simulation_state to persona_runs:', err);
      }

      // analyticsSpec and metricSnapshot columns
      try {
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name='scenarios' AND column_name='analytics_spec'
            ) THEN
              ALTER TABLE scenarios ADD COLUMN analytics_spec jsonb;
            END IF;
          END $$;
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name='feedbacks' AND column_name='metric_snapshot'
            ) THEN
              ALTER TABLE feedbacks ADD COLUMN metric_snapshot jsonb;
            END IF;
          END $$;
        `);
        console.log('✅ scenarios.analytics_spec and feedbacks.metric_snapshot columns ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add analytics_spec/metric_snapshot columns:', err);
      }

      // scenario_versions table
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "scenario_versions" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "scenario_id" varchar NOT NULL REFERENCES "scenarios"("id"),
            "version" integer NOT NULL,
            "status" varchar(20) NOT NULL DEFAULT 'published',
            "content_snapshot" jsonb NOT NULL,
            "evaluation_harness_snapshot" jsonb,
            "published_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "published_by" varchar REFERENCES "users"("id")
          );
          CREATE INDEX IF NOT EXISTS "idx_scenario_versions_scenario_id" ON "scenario_versions"("scenario_id");
          CREATE INDEX IF NOT EXISTS "idx_scenario_versions_status" ON "scenario_versions"("status");
        `);
        console.log('✅ scenario_versions table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create scenario_versions table:', err);
      }

      // scenario_overrides table
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "scenario_overrides" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "organization_id" varchar NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
            "scenario_id" varchar NOT NULL REFERENCES "scenarios"("id") ON DELETE cascade,
            "override" jsonb NOT NULL,
            "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
            "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
          );
          CREATE INDEX IF NOT EXISTS "idx_scenario_overrides_org_id" ON "scenario_overrides"("organization_id");
          CREATE INDEX IF NOT EXISTS "idx_scenario_overrides_scenario_id" ON "scenario_overrides"("scenario_id");
          CREATE UNIQUE INDEX IF NOT EXISTS "uniq_scenario_overrides_org_scenario" ON "scenario_overrides"("organization_id", "scenario_id");
        `);
        console.log('✅ scenario_overrides table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create scenario_overrides table:', err);
      }

      // organization_persona_image_settings table
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "organization_persona_image_settings" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "organization_id" varchar NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
            "default_template_key" varchar(32),
            "language_template_map" jsonb NOT NULL DEFAULT '{}'::jsonb,
            "persona_overrides" jsonb NOT NULL DEFAULT '{}'::jsonb,
            "updated_by" varchar REFERENCES "users"("id"),
            "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
            "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
          );
          CREATE UNIQUE INDEX IF NOT EXISTS "uniq_org_persona_image_settings_org_id" ON "organization_persona_image_settings"("organization_id");
        `);
        console.log('✅ organization_persona_image_settings table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create organization_persona_image_settings table:', err);
      }

      // company_persona_image_settings table — company defaults inherited by child organizations
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "company_persona_image_settings" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "company_id" varchar NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
            "default_template_key" varchar(32),
            "language_template_map" jsonb NOT NULL DEFAULT '{}'::jsonb,
            "persona_overrides" jsonb NOT NULL DEFAULT '{}'::jsonb,
            "updated_by" varchar REFERENCES "users"("id"),
            "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
            "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
          );
          CREATE UNIQUE INDEX IF NOT EXISTS "uniq_company_persona_image_settings_company_id"
            ON "company_persona_image_settings"("company_id");
        `);
        console.log('✅ company_persona_image_settings table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create company_persona_image_settings table:', err);
      }

      // scenario_runs version columns
      try {
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenario_runs' AND column_name='scenario_version_id') THEN
              ALTER TABLE "scenario_runs" ADD COLUMN "scenario_version_id" varchar REFERENCES "scenario_versions"("id");
            END IF;
          END $$;
          DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenario_runs' AND column_name='scenario_snapshot') THEN
              ALTER TABLE "scenario_runs" ADD COLUMN "scenario_snapshot" jsonb;
            END IF;
          END $$;
          DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='scenario_runs' AND column_name='evaluation_harness_snapshot') THEN
              ALTER TABLE "scenario_runs" ADD COLUMN "evaluation_harness_snapshot" jsonb;
            END IF;
          END $$;
        `);
        console.log('✅ scenario_runs version columns ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add version columns to scenario_runs:', err);
      }

      // simulation_events table
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS simulation_events (
            id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
            persona_run_id varchar NOT NULL REFERENCES persona_runs(id) ON DELETE CASCADE,
            scenario_run_id varchar,
            turn_index integer NOT NULL DEFAULT 0,
            turn_id varchar,
            event_type varchar NOT NULL,
            tool_name varchar,
            args jsonb,
            result jsonb,
            state_before jsonb,
            state_after jsonb,
            state_version_before integer,
            state_version_after integer,
            include_in_report boolean NOT NULL DEFAULT true,
            created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
        `);
        await client.query(`
          CREATE INDEX IF NOT EXISTS idx_simulation_events_persona_run_id ON simulation_events(persona_run_id);
          CREATE INDEX IF NOT EXISTS idx_simulation_events_turn_index ON simulation_events(turn_index);
        `);
        console.log('✅ simulation_events table ensured');
      } catch (err) {
        console.warn('⚠️ Failed to create simulation_events table:', err);
      }

      // Voice recognition evidence is read as soon as a realtime session
      // connects. Keep this table in the startup migration path as well as the
      // numbered SQL migration so existing development databases are usable.
      await queryWithTimeout(client, 'Voice recognition evidence table created/verified', `
        CREATE TABLE IF NOT EXISTS "voice_utterances" (
          "id" varchar PRIMARY KEY,
          "persona_run_id" varchar NOT NULL REFERENCES "persona_runs"("id") ON DELETE CASCADE,
          "language" varchar NOT NULL,
          "provider" varchar NOT NULL,
          "provider_text" text,
          "provider_final" boolean NOT NULL DEFAULT false,
          "candidate_text" text,
          "canonical_text" text,
          "source" varchar,
          "status" varchar NOT NULL DEFAULT 'processing',
          "reason" varchar,
          "revision" integer NOT NULL DEFAULT 0,
          "capture_generation" integer NOT NULL,
          "speech_seq" integer NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS "idx_voice_utterances_run"
          ON "voice_utterances"("persona_run_id");
      `);

      // ─── Server-owned conversation ledger (not enrolled during migration) ──
      // Preparation only: no legacy runs or live sessions are enrolled here.
      await queryWithTimeout(client, 'Conversation ledger tables created/verified', `
        CREATE TABLE IF NOT EXISTS "conversation_ledger_runs" (
          "persona_run_id" varchar PRIMARY KEY REFERENCES "persona_runs"("id") ON DELETE CASCADE,
          "version" integer NOT NULL DEFAULT 1 CHECK (version = 1),
          "cursor" integer NOT NULL DEFAULT 0 CHECK (cursor >= 0),
          "generation" integer NOT NULL DEFAULT 0 CHECK (generation >= 0),
          "status" text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
          "recognition_required" boolean NOT NULL,
          "persona_id" text NOT NULL,
          "capture_generation" integer,
          "capture_sequence" integer,
          "capture_gaps" integer NOT NULL DEFAULT 0,
          "bound_context" jsonb NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS "conversation_ledger_utterances" (
          "persona_run_id" varchar NOT NULL REFERENCES "conversation_ledger_runs"("persona_run_id") ON DELETE CASCADE,
          "id" varchar NOT NULL,
          "sequence" integer NOT NULL,
          "updated_sequence" integer NOT NULL,
          "revision" integer NOT NULL DEFAULT 1,
          "generation" integer NOT NULL,
          "speaker" text NOT NULL CHECK (speaker IN ('user', 'ai')),
          "mode" text NOT NULL CHECK (mode IN ('text', 'voice')),
          "persona_id" text NOT NULL,
          "response_to" varchar,
          "provider" text NOT NULL,
          "provider_response_id" varchar,
          "provider_event_id" varchar,
          "capture_generation" integer,
          "capture_sequence" integer,
          "capture_state" text NOT NULL,
          "capture_reason" text,
          "provider_state" text NOT NULL,
          "recognition_state" text NOT NULL,
          "recognition_source" text,
          "playback_state" text NOT NULL,
          "provider_text" text NOT NULL DEFAULT '',
          "candidate_text" text,
          "canonical_text" text,
          "reason" text,
          PRIMARY KEY ("persona_run_id", "id")
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "ledger_utterance_sequence" ON "conversation_ledger_utterances"("persona_run_id", "sequence");
        CREATE UNIQUE INDEX IF NOT EXISTS "ledger_provider_event" ON "conversation_ledger_utterances"("persona_run_id", "provider", "provider_event_id");
        CREATE UNIQUE INDEX IF NOT EXISTS "ledger_provider_response" ON "conversation_ledger_utterances"("persona_run_id", "provider", "provider_response_id");
        CREATE TABLE IF NOT EXISTS "conversation_ledger_events" (
          "persona_run_id" varchar NOT NULL REFERENCES "conversation_ledger_runs"("persona_run_id") ON DELETE CASCADE,
          "event_id" varchar NOT NULL,
          "sequence" integer NOT NULL,
          "payload_hash" varchar(64) NOT NULL,
          "command" jsonb NOT NULL,
          "ack" jsonb NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY ("persona_run_id", "event_id")
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "ledger_event_sequence" ON "conversation_ledger_events"("persona_run_id", "sequence");
        CREATE TABLE IF NOT EXISTS "conversation_ledger_snapshots" (
          "id" varchar PRIMARY KEY,
          "persona_run_id" varchar NOT NULL REFERENCES "conversation_ledger_runs"("persona_run_id") ON DELETE CASCADE,
          "revision" integer NOT NULL,
          "hash" varchar(64) NOT NULL,
          "content" jsonb NOT NULL,
          "blocked_reasons" jsonb NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "ledger_snapshot_revision" ON "conversation_ledger_snapshots"("persona_run_id", "revision");
      `);
      await queryWithTimeout(client, 'Culture Map tables created/verified', `
        CREATE TABLE IF NOT EXISTS "culture_profiles" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "owner_id" varchar NOT NULL,
          "version" integer DEFAULT 1 NOT NULL CHECK ("version" > 0),
          "content" jsonb NOT NULL,
          "is_deleted" boolean DEFAULT false NOT NULL,
          "created_at" timestamp DEFAULT now() NOT NULL,
          "updated_at" timestamp DEFAULT now() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS "culture_profile_versions" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "profile_id" uuid NOT NULL REFERENCES "culture_profiles"("id"),
          "version" integer NOT NULL CHECK ("version" > 0),
          "content" jsonb NOT NULL,
          "created_by" varchar NOT NULL,
          "created_at" timestamp DEFAULT now() NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "culture_profile_version_unique" ON "culture_profile_versions" ("profile_id", "version");
      `);
      await queryWithTimeout(client, 'Conversation ledger report history created/verified', `
        CREATE TABLE IF NOT EXISTS "conversation_ledger_reports" (
          "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
          "persona_run_id" varchar NOT NULL REFERENCES "persona_runs"("id") ON DELETE CASCADE,
          "snapshot_id" varchar NOT NULL REFERENCES "conversation_ledger_snapshots"("id") ON DELETE CASCADE,
          "payload" jsonb NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "ledger_report_snapshot" ON "conversation_ledger_reports"("persona_run_id", "snapshot_id");
      `);
      await queryWithTimeout(client, 'Conversation ledger runtime bridge ensured', `
        ALTER TABLE "persona_runs" ADD COLUMN IF NOT EXISTS "transcript_protocol" varchar NOT NULL DEFAULT 'legacy';
        ALTER TABLE "persona_runs" ADD COLUMN IF NOT EXISTS "duplex_runtime" jsonb;
        ALTER TABLE "persona_runs" ADD COLUMN IF NOT EXISTS "language" varchar;
        ALTER TABLE "conversation_ledger_utterances" ADD COLUMN IF NOT EXISTS "metadata" jsonb NOT NULL DEFAULT '{}';
        ALTER TABLE "conversation_ledger_utterances" ADD COLUMN IF NOT EXISTS "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;
      `);

      // ─── Agent API Tables (Phase 1A) ──────────────────────────────────────
      await queryWithTimeout(client, 'Agent API tables created/verified', `
        -- agent_api_keys
        CREATE TABLE IF NOT EXISTS "agent_api_keys" (
          "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "name" varchar NOT NULL,
          "key_hash" varchar NOT NULL,
          "key_prefix" varchar(16) NOT NULL,
          "environment" varchar(10) NOT NULL DEFAULT 'live',
          "owner_user_id" varchar NOT NULL REFERENCES "users"("id"),
          "organization_id" varchar NOT NULL,
          "scopes" text[] NOT NULL DEFAULT '{}',
          "allowed_ips" text[] NOT NULL DEFAULT '{}',
          "allowed_origins" text[] NOT NULL DEFAULT '{}',
          "rate_limit_per_minute" integer NOT NULL DEFAULT 60,
          "expires_at" timestamp,
          "last_used_at" timestamp,
          "revoked_at" timestamp,
          "revoked_by_user_id" varchar REFERENCES "users"("id"),
          "revocation_reason" text,
          "is_active" boolean NOT NULL DEFAULT true,
          "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "agent_api_keys_key_hash_unique" UNIQUE("key_hash")
        );
        CREATE INDEX IF NOT EXISTS "idx_agent_api_keys_key_prefix" ON "agent_api_keys"("key_prefix");
        CREATE INDEX IF NOT EXISTS "idx_agent_api_keys_org_id" ON "agent_api_keys"("organization_id");
        CREATE INDEX IF NOT EXISTS "idx_agent_api_keys_owner" ON "agent_api_keys"("owner_user_id");

        -- agent_key_scenarios
        CREATE TABLE IF NOT EXISTS "agent_key_scenarios" (
          "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "agent_key_id" varchar NOT NULL REFERENCES "agent_api_keys"("id") ON DELETE CASCADE,
          "scenario_id" text NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "agent_key_scenarios_unique" UNIQUE("agent_key_id", "scenario_id")
        );
        CREATE INDEX IF NOT EXISTS "idx_agent_key_scenarios_key" ON "agent_key_scenarios"("agent_key_id");

        -- audit_logs
        CREATE TABLE IF NOT EXISTS "audit_logs" (
          "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "actor_user_id" varchar REFERENCES "users"("id"),
          "organization_id" varchar,
          "action" varchar NOT NULL,
          "target_type" varchar,
          "target_id" varchar,
          "metadata" jsonb,
          "ip" varchar,
          "user_agent" text,
          "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS "idx_audit_logs_actor" ON "audit_logs"("actor_user_id");
        CREATE INDEX IF NOT EXISTS "idx_audit_logs_org" ON "audit_logs"("organization_id");
        CREATE INDEX IF NOT EXISTS "idx_audit_logs_action" ON "audit_logs"("action");
        CREATE INDEX IF NOT EXISTS "idx_audit_logs_created" ON "audit_logs"("created_at");

        -- ai_usage_logs: add agent_key_id column if not exists (Phase 1A only)
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ai_usage_logs' AND column_name = 'agent_key_id') THEN
            ALTER TABLE "ai_usage_logs" ADD COLUMN "agent_key_id" varchar;
          END IF;
        END $$;
      `);
      console.log('✅ Agent API tables created/verified');

      // Multi-persona tracking columns for persona_runs
      try {
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name='persona_runs' AND column_name='active_persona_index'
            ) THEN
              ALTER TABLE persona_runs ADD COLUMN active_persona_index integer NOT NULL DEFAULT 0;
            END IF;
          END $$;
        `);
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name='persona_runs' AND column_name='persona_switch_log'
            ) THEN
              ALTER TABLE persona_runs ADD COLUMN persona_switch_log jsonb;
            END IF;
          END $$;
        `);
        console.log('✅ persona_runs multi-persona columns ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add multi-persona columns to persona_runs:', err);
      }

      // Migrate all deprecated/invalid realtime model names to gemini-3.1-flash-live-preview.
      // Per Google official docs: gemini-3.1-flash-live-preview uses v1beta bidiGenerateContent.
      // All previous names (gemini-live-2.5-flash-preview, gemini-live-2.5-flash-native-audio, etc.) are invalid.
      // The allowlist is REALTIME_MODEL_MIGRATION_ALLOWLIST (exported above) so tests can verify it.
      try {
        const allowedLiteral = Array.from(REALTIME_MODEL_MIGRATION_ALLOWLIST)
          .map(v => `'${v}'`)
          .join(', ');
        await client.query(`
          UPDATE system_settings
          SET value = 'gemini-3.1-flash-live-preview', updated_at = now()
          WHERE category = 'ai'
            AND key = 'model_realtime'
            AND value NOT IN (${allowedLiteral})
        `);
        console.log('✅ Realtime model setting migrated (all deprecated models → gemini-3.1-flash-live-preview)');
      } catch (err) {
        console.warn('⚠️ Failed to migrate deprecated realtime model setting:', err);
      }

      // Add cached_tokens column to agent_usage_daily if not exists
      try {
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'agent_usage_daily' AND column_name = 'cached_tokens'
            ) THEN
              ALTER TABLE "agent_usage_daily" ADD COLUMN "cached_tokens" integer NOT NULL DEFAULT 0;
            END IF;
          END $$;
        `);
        console.log('✅ agent_usage_daily.cached_tokens column ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add cached_tokens column to agent_usage_daily:', err);
      }

      // Backfill isPrimary on multi-persona scenarios that have none set.
      // Sets isPrimary=true on persona[0] (the default primary) for any scenario
      // where >1 persona exists but no persona has isPrimary=true yet.
      try {
        const bfResult = await client.query(`
          UPDATE scenarios
          SET personas = jsonb_set(personas, '{0,isPrimary}', 'true'::jsonb)
          WHERE jsonb_array_length(personas) > 1
            AND is_deleted = false
            AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(personas) p
              WHERE (p->>'isPrimary')::boolean IS TRUE
            )
        `);
        if (bfResult.rowCount && bfResult.rowCount > 0) {
          console.log(`✅ Backfilled isPrimary on ${bfResult.rowCount} multi-persona scenario(s)`);
        } else {
          console.log('✅ Multi-persona isPrimary backfill: no scenarios needed updating');
        }
      } catch (err) {
        console.warn('⚠️ Failed to backfill multi-persona isPrimary:', err);
      }

      // Backfill triggerHints and entryLine for known multi-persona scenarios.
      // These are scenario-context-aware values written once; idempotent because
      // the WHERE clause only matches personas that still lack the fields.
      try {
        // 스마트폰 생산법인장: 이수진 (persona[1], 생산팀 팀장)
        await client.query(`
          UPDATE scenarios
          SET personas = jsonb_build_array(
            personas->0,
            (personas->1)
              || '{"triggerHints":["사용자가 생산팀 입장을 직접 들어야 할 필요가 있을 때","구매팀과의 협상이 교착 상태에 빠졌을 때","생산 현장의 구체적인 어려움 파악이 필요할 때"]}'::jsonb
              || '{"entryLine":"생산팀장 이수진입니다. 제 팀원들 입장도 직접 말씀드리고 싶어서 왔습니다."}'::jsonb
          )
          WHERE id = '스마트폰-생산법인장-핵심-2026-03-27T14-21-50'
            AND jsonb_array_length(personas) = 2
            AND personas->1->>'triggerHints' IS NULL
        `);

        // N-Core persona[1]: 이수진 (선임 연구원)
        await client.query(`
          UPDATE scenarios
          SET personas = jsonb_set(
            jsonb_set(personas, '{1,triggerHints}',
              '["팀 화합이나 인간적인 문제 해결이 필요할 때","부서장과 신입사원 사이의 비공식적인 중재가 필요할 때","사용자가 팀 내 분위기 파악을 원할 때"]'::jsonb),
            '{1,entryLine}',
            '"잠깐 제가 끼어들어도 될까요? 팀 분위기가 걱정되어서요, 제가 중간에서 조율해볼 수 있을 것 같아요."'::jsonb
          )
          WHERE id = 'new-project-ncore-2026-01-21T08-00-02'
            AND jsonb_array_length(personas) = 3
            AND personas->1->>'triggerHints' IS NULL
        `);
        // N-Core persona[2]: 박지원 (PM)
        await client.query(`
          UPDATE scenarios
          SET personas = jsonb_set(
            jsonb_set(personas, '{2,triggerHints}',
              '["사용자가 공식적인 역할 조율 또는 프로젝트 전체 관점의 해결책을 요청할 때","부서장 권한 밖의 문제 해결이 필요할 때","과거 프로젝트 실패 사례나 데이터 기반 근거가 필요할 때"]'::jsonb),
            '{2,entryLine}',
            '"프로젝트 매니저 박지원입니다. 이 문제를 건설적으로 해결하는 데 제가 도움을 드릴 수 있을 것 같아서요."'::jsonb
          )
          WHERE id = 'new-project-ncore-2026-01-21T08-00-02'
            AND jsonb_array_length(personas) = 3
            AND personas->2->>'triggerHints' IS NULL
        `);

        // 코드 리뷰 persona[1]: 박수진 (PM)
        await client.query(`
          UPDATE scenarios
          SET personas = jsonb_set(
            jsonb_set(personas, '{1,triggerHints}',
              '["프로젝트 일정 지연이 심각해질 때","갈등 중재 및 빠른 합의 도출이 필요할 때","사용자가 PM의 도움을 요청할 때"]'::jsonb),
            '{1,entryLine}',
            '"PM 박수진입니다. 오늘 안에 이 문제를 꼭 해결해야 해서요, 제가 중간에서 조율해볼게요."'::jsonb
          )
          WHERE id = '코드-리뷰-터진-2026-01-21T04-34-21'
            AND jsonb_array_length(personas) = 3
            AND personas->1->>'triggerHints' IS NULL
        `);
        // 코드 리뷰 persona[2]: 이유진 (CTO)
        await client.query(`
          UPDATE scenarios
          SET personas = jsonb_set(
            jsonb_set(personas, '{2,triggerHints}',
              '["경영진 차원의 결정이 필요할 때","사용자가 CTO에게 직접 에스컬레이션을 요청할 때","팀 문화 개선 차원의 논의가 필요할 때"]'::jsonb),
            '{2,entryLine}',
            '"CTO 이유진입니다. 이번 상황을 단순히 넘기기가 어렵겠다 싶어서 직접 나왔습니다."'::jsonb
          )
          WHERE id = '코드-리뷰-터진-2026-01-21T04-34-21'
            AND jsonb_array_length(personas) = 3
            AND personas->2->>'triggerHints' IS NULL
        `);
        console.log('✅ Multi-persona triggerHints/entryLine backfill completed');
      } catch (err) {
        console.warn('⚠️ Failed to backfill multi-persona triggerHints/entryLine:', err);
      }

      // Migrate legacy stale-active runs to abandoned
      // A stale-active run is one where a newer run (same user+scenario) exists that was started later.
      try {
        const result = await client.query(`
          UPDATE scenario_runs sr
          SET status = 'abandoned'
          WHERE sr.status = 'active'
            AND EXISTS (
              SELECT 1 FROM scenario_runs newer
              WHERE newer.user_id = sr.user_id
                AND newer.scenario_id = sr.scenario_id
                AND newer.id != sr.id
                AND newer.started_at > sr.started_at
            )
        `);
        if (result.rowCount && result.rowCount > 0) {
          console.log(`✅ Migrated ${result.rowCount} legacy stale-active scenario run(s) to abandoned`);
        } else {
          console.log('✅ No legacy stale-active scenario runs to migrate');
        }
      } catch (err) {
        console.warn('⚠️ Failed to migrate legacy stale-active runs:', err);
      }

      // Add cached_tokens column to ai_usage_logs if not exists
      try {
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'ai_usage_logs' AND column_name = 'cached_tokens'
            ) THEN
              ALTER TABLE "ai_usage_logs" ADD COLUMN "cached_tokens" integer NOT NULL DEFAULT 0;
            END IF;
          END $$;
        `);
        console.log('✅ ai_usage_logs.cached_tokens column ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add cached_tokens column to ai_usage_logs:', err);
      }

      // Agent Webhook tables
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "agent_webhooks" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "agent_key_id" varchar NOT NULL REFERENCES "agent_api_keys"("id") ON DELETE CASCADE,
            "url" text NOT NULL,
            "events" text[] NOT NULL DEFAULT '{}',
            "secret_key" varchar NOT NULL,
            "is_active" boolean NOT NULL DEFAULT true,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          DO $$ BEGIN
            IF EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'agent_webhooks' AND column_name = 'secret_hash'
            ) THEN
              ALTER TABLE "agent_webhooks" RENAME COLUMN "secret_hash" TO "secret_key";
            END IF;
          END $$;
          CREATE INDEX IF NOT EXISTS "idx_agent_webhooks_key_id" ON "agent_webhooks"("agent_key_id");
          CREATE INDEX IF NOT EXISTS "idx_agent_webhooks_active" ON "agent_webhooks"("agent_key_id", "is_active");

          CREATE TABLE IF NOT EXISTS "agent_webhook_deliveries" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "webhook_id" varchar NOT NULL REFERENCES "agent_webhooks"("id") ON DELETE CASCADE,
            "delivery_id" varchar NOT NULL,
            "event" varchar NOT NULL,
            "payload" jsonb NOT NULL,
            "status_code" integer,
            "attempt" integer NOT NULL DEFAULT 1,
            "succeeded_at" timestamp,
            "next_retry_at" timestamp,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS "idx_agent_webhook_deliveries_webhook" ON "agent_webhook_deliveries"("webhook_id");
          CREATE INDEX IF NOT EXISTS "idx_agent_webhook_deliveries_retry" ON "agent_webhook_deliveries"("next_retry_at");
          DELETE FROM "agent_webhook_deliveries" a USING "agent_webhook_deliveries" b
          WHERE a."webhook_id" = b."webhook_id"
            AND a."delivery_id" = b."delivery_id"
            AND a."attempt" = b."attempt"
            AND (a."created_at", a."id") > (b."created_at", b."id");
          CREATE UNIQUE INDEX IF NOT EXISTS "idx_agent_webhook_deliveries_claim"
            ON "agent_webhook_deliveries" ("webhook_id", "delivery_id", "attempt");

          -- Add latency_ms column if not yet present (idempotent)
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'agent_webhook_deliveries' AND column_name = 'latency_ms'
            ) THEN
              ALTER TABLE "agent_webhook_deliveries" ADD COLUMN "latency_ms" integer;
            END IF;
          END $$;
        `);
        console.log('✅ Agent webhook tables created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create agent webhook tables:', err);
      }

      // Add tokens_estimated column to ai_usage_logs if not exists
      try {
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'ai_usage_logs' AND column_name = 'tokens_estimated'
            ) THEN
              ALTER TABLE "ai_usage_logs" ADD COLUMN "tokens_estimated" boolean NOT NULL DEFAULT false;
            END IF;
          END $$;
        `);
        console.log('✅ ai_usage_logs.tokens_estimated column ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add tokens_estimated column to ai_usage_logs:', err);
      }

      // Add estimated_request_count column to agent_usage_daily if not exists
      try {
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'agent_usage_daily' AND column_name = 'estimated_request_count'
            ) THEN
              ALTER TABLE "agent_usage_daily" ADD COLUMN "estimated_request_count" integer NOT NULL DEFAULT 0;
            END IF;
          END $$;
        `);
        console.log('✅ agent_usage_daily.estimated_request_count column ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add estimated_request_count column to agent_usage_daily:', err);
      }

      // Self-service integration developer accounts (admin-approved before keys can be issued)
      try {
        await client.query(`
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
        `);
        console.log('✅ integration_developers table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create integration_developers table:', err);
      }

      // Generated key prefixes ("rpb_live_" + 8 hex = 17 chars) exceed the original varchar(16).
      try {
        await client.query(`ALTER TABLE "agent_api_keys" ALTER COLUMN "key_prefix" TYPE varchar(32)`);
        console.log('✅ agent_api_keys.key_prefix widened to 32');
      } catch (err) {
        console.warn('⚠️ Failed to widen agent_api_keys.key_prefix:', err);
      }

      // Create agent_key_alerts table for low real-token-rate in-app notifications
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "agent_key_alerts" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "agent_key_id" varchar NOT NULL REFERENCES "agent_api_keys"("id") ON DELETE CASCADE,
            "agent_key_name" varchar NOT NULL,
            "organization_id" varchar NOT NULL,
            "period" varchar(7) NOT NULL,
            "real_token_rate" integer NOT NULL,
            "threshold" integer NOT NULL,
            "acknowledged_at" timestamp,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE UNIQUE INDEX IF NOT EXISTS "idx_agent_key_alerts_key_period" ON "agent_key_alerts"("agent_key_id", "period");
          CREATE INDEX IF NOT EXISTS "idx_agent_key_alerts_org" ON "agent_key_alerts"("organization_id");
          CREATE INDEX IF NOT EXISTS "idx_agent_key_alerts_created" ON "agent_key_alerts"("created_at");
        `);
        console.log('✅ agent_key_alerts table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create agent_key_alerts table:', err);
      }

      // Add notification_method column to agent_key_alerts (idempotent)
      try {
        await client.query(`
          ALTER TABLE "agent_key_alerts"
            ADD COLUMN IF NOT EXISTS "notification_method" varchar(10) NOT NULL DEFAULT 'in_app';
        `);
        console.log('✅ agent_key_alerts.notification_method column ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add agent_key_alerts.notification_method column:', err);
      }

      // Add delivered_via column to agent_key_alerts (idempotent)
      try {
        await client.query(`
          ALTER TABLE "agent_key_alerts"
            ADD COLUMN IF NOT EXISTS "delivered_via" text[] NOT NULL DEFAULT '{}';
        `);
        console.log('✅ agent_key_alerts.delivered_via column ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add agent_key_alerts.delivered_via column:', err);
      }

      // Plans and Subscriptions tables for token-based billing
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "plans" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "name" varchar NOT NULL,
            "token_quota_monthly" integer NOT NULL,
            "price_usd_monthly" double precision NOT NULL DEFAULT 0,
            "features" jsonb DEFAULT '{}'::jsonb,
            "is_active" boolean NOT NULL DEFAULT true,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "plans_name_unique" UNIQUE("name")
          );
        `);
        console.log('✅ plans table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create plans table:', err);
      }

      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "subscriptions" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "user_id" varchar REFERENCES "users"("id") ON DELETE CASCADE,
            "org_id" varchar,
            "plan_id" varchar NOT NULL REFERENCES "plans"("id"),
            "cycle_start" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "tokens_used_this_cycle" integer NOT NULL DEFAULT 0,
            "status" varchar NOT NULL DEFAULT 'active',
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS "idx_subscriptions_user_id" ON "subscriptions"("user_id");
          CREATE INDEX IF NOT EXISTS "idx_subscriptions_plan_id" ON "subscriptions"("plan_id");
        `);
        console.log('✅ subscriptions table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create subscriptions table:', err);
      }

      // Add org_id column to existing subscriptions table (idempotent)
      try {
        await client.query(`
          ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "org_id" varchar;
          CREATE INDEX IF NOT EXISTS "idx_subscriptions_org_id" ON "subscriptions"("org_id");
        `);
        console.log('✅ subscriptions.org_id column ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add subscriptions.org_id column:', err);
      }

      // Drop NOT NULL constraint on subscriptions.user_id (to allow org-level subscriptions)
      try {
        await client.query(`
          ALTER TABLE "subscriptions" ALTER COLUMN "user_id" DROP NOT NULL;
        `);
        console.log('✅ subscriptions.user_id nullable constraint updated');
      } catch (err) {
        // May fail if already nullable or constraint doesn't exist — non-fatal
        console.warn('⚠️ subscriptions.user_id nullable update (non-fatal):', (err as any).message?.substring(0, 80));
      }

      // HR benchmark targets table
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "hr_benchmark_targets" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "org_id" varchar NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
            "dimension_key" varchar NOT NULL,
            "dimension_name" varchar NOT NULL DEFAULT '',
            "target_score" double precision NOT NULL DEFAULT 3.5,
            "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS "idx_hr_benchmark_targets_org_id" ON "hr_benchmark_targets"("org_id");
        `);
        console.log('✅ hr_benchmark_targets table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create hr_benchmark_targets table:', err);
      }

      // Store packs table
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "store_packs" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "name" varchar NOT NULL,
            "description" text NOT NULL DEFAULT '',
            "cover_image_key" text,
            "price_usd" double precision NOT NULL DEFAULT 0,
            "plan_tier_minimum" varchar(20),
            "is_active" boolean NOT NULL DEFAULT true,
            "scenario_count" integer NOT NULL DEFAULT 0,
            "persona_count" integer NOT NULL DEFAULT 0,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
        `);
        console.log('✅ store_packs table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create store_packs table:', err);
      }

      // Store entitlements table
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "store_entitlements" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "org_id" varchar NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
            "pack_id" varchar NOT NULL REFERENCES "store_packs"("id") ON DELETE CASCADE,
            "unlocked_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "unlocked_by" varchar
          );
          CREATE INDEX IF NOT EXISTS "idx_store_entitlements_org_id" ON "store_entitlements"("org_id");
          CREATE INDEX IF NOT EXISTS "idx_store_entitlements_pack_id" ON "store_entitlements"("pack_id");
          CREATE UNIQUE INDEX IF NOT EXISTS "uniq_store_entitlements_org_pack" ON "store_entitlements"("org_id", "pack_id");
        `);
        console.log('✅ store_entitlements table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create store_entitlements table:', err);
      }

      // Store columns on scenarios
      try {
        await client.query(`
          ALTER TABLE "scenarios"
            ADD COLUMN IF NOT EXISTS "store_listed" boolean NOT NULL DEFAULT false,
            ADD COLUMN IF NOT EXISTS "store_price_usd" double precision,
            ADD COLUMN IF NOT EXISTS "store_pack_id" varchar;
        `);
        console.log('✅ scenarios store columns ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add scenarios store columns:', err);
      }

      // intro_video_mode column on scenarios
      try {
        await client.query(`
          ALTER TABLE "scenarios"
            ADD COLUMN IF NOT EXISTS "intro_video_mode" text DEFAULT 'none';
        `);
        // Backfill: scenarios with an existing introVideoUrl get 'custom', others stay 'none'
        await client.query(`
          UPDATE "scenarios"
          SET "intro_video_mode" = 'custom'
          WHERE "intro_video_url" IS NOT NULL
            AND "intro_video_url" != ''
            AND ("intro_video_mode" IS NULL OR "intro_video_mode" = 'none');
        `);
        console.log('✅ scenarios intro_video_mode column ensured and backfilled');
      } catch (err) {
        console.warn('⚠️ Failed to add scenarios intro_video_mode column:', err);
      }

      // Store columns on mbti_personas
      try {
        await client.query(`
          ALTER TABLE "mbti_personas"
            ADD COLUMN IF NOT EXISTS "store_listed" boolean NOT NULL DEFAULT false,
            ADD COLUMN IF NOT EXISTS "store_price_usd" double precision,
            ADD COLUMN IF NOT EXISTS "store_pack_id" varchar;
        `);
        console.log('✅ mbti_personas store columns ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add mbti_personas store columns:', err);
      }

      // Stripe payment columns on store_entitlements
      try {
        await client.query(`
          ALTER TABLE "store_entitlements"
            ADD COLUMN IF NOT EXISTS "stripe_charge_id" text,
            ADD COLUMN IF NOT EXISTS "stripe_session_id" text;
        `);
        console.log('✅ store_entitlements stripe columns ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add store_entitlements stripe columns:', err);
      }

      // The correct unique index for the voice-session upsert is the 3-column key
      // (persona_run_id, turn_index, sender).  Including sender is required because
      // different senders (user / ai) can legitimately occupy the same turn_index
      // slot, and the ON CONFLICT clause in the batch-upsert route targets all three
      // columns.  A 2-column index on (persona_run_id, turn_index) alone would create
      // a false uniqueness violation when a user turn and an AI turn share the same
      // position, and — crucially — an ON CONFLICT target that does NOT match an
      // existing index causes Postgres to reject the statement outright, allowing
      // duplicate rows to accumulate across voice-session reconnects.
      //
      // This step is idempotent: if the 3-column index already exists we skip the
      // DROP/CREATE.  If a 2-column index was previously created by an earlier
      // (incorrect) migration, we drop it and recreate with all three columns.
      try {
        const indexResult = await client.query(`
          SELECT indexdef
          FROM pg_indexes
          WHERE tablename = 'chat_messages'
            AND indexname = 'idx_chat_messages_upsert_key';
        `);

        const indexDef: string = indexResult.rows[0]?.indexdef ?? '';
        const hasCorrectThreeColumnIndex = indexDef.includes('sender');

        if (hasCorrectThreeColumnIndex) {
          console.log('✅ chat_messages upsert unique index already correct (3-column), skipped');
        } else {
          // Either a 2-column index exists (wrong) or no index exists yet.
          // Before creating the 3-column unique index, remove any pre-existing
          // duplicate (persona_run_id, turn_index, sender) rows. Keep the newest
          // row per group (highest id) to preserve the most recent message content.
          await client.query(`
            DELETE FROM chat_messages
            WHERE id IN (
              SELECT id FROM (
                SELECT id,
                       ROW_NUMBER() OVER (
                         PARTITION BY persona_run_id, turn_index, sender
                         ORDER BY id DESC
                       ) AS rn
                FROM chat_messages
              ) ranked
              WHERE rn > 1
            );
          `);
          // Drop whatever index exists (2-column or none) and create the correct one.
          await client.query(`
            DROP INDEX IF EXISTS "idx_chat_messages_upsert_key";
          `);
          await client.query(`
            CREATE UNIQUE INDEX "idx_chat_messages_upsert_key"
              ON "chat_messages"("persona_run_id", "turn_index", "sender");
          `);
          console.log('✅ chat_messages upsert unique index created/corrected to 3-column (persona_run_id, turn_index, sender)');
        }
      } catch (err) {
        console.warn('⚠️ Failed to ensure chat_messages upsert index:', err);
      }

      // A provider-final user transcript carries a stable logical turn ID.
      // Persisting it gives replay/reconnect saves an immutable idempotency key
      // independent of mutable array position.
      try {
        await client.query(`
          ALTER TABLE "chat_messages"
            ADD COLUMN IF NOT EXISTS "voice_turn_id" varchar,
            ADD COLUMN IF NOT EXISTS "voice_transcript_final" boolean NOT NULL DEFAULT false;
          CREATE UNIQUE INDEX IF NOT EXISTS "idx_chat_messages_voice_turn_id"
            ON "chat_messages"("persona_run_id", "voice_turn_id");
        `);
        console.log('✅ chat_messages voice transcript turn identity ensured');
      } catch (err) {
        console.warn('⚠️ Failed to ensure chat_messages voice turn identity:', err);
      }

      // few_shot_examples table
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "few_shot_examples" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "dimension_id" varchar NOT NULL REFERENCES "evaluation_dimensions"("id") ON DELETE CASCADE,
            "context" text,
            "transcript" text NOT NULL,
            "score" integer NOT NULL,
            "rationale" text NOT NULL,
            "is_active" boolean DEFAULT true NOT NULL,
            "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
          );
          CREATE INDEX IF NOT EXISTS "idx_few_shot_examples_dimension" ON "few_shot_examples"("dimension_id");
        `);
        console.log('✅ few_shot_examples table ensured');
      } catch (err) {
        console.warn('⚠️ Failed to ensure few_shot_examples table:', err);
      }

      // criteria_set_few_shot_examples table
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "criteria_set_few_shot_examples" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "criteria_set_id" varchar NOT NULL REFERENCES "evaluation_criteria_sets"("id") ON DELETE CASCADE,
            "source_feedback_id" varchar REFERENCES "feedbacks"("id") ON DELETE SET NULL,
            "context" text,
            "transcript" text NOT NULL,
            "dimension_scores" jsonb NOT NULL,
            "is_active" boolean DEFAULT true NOT NULL,
            "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
          );
          CREATE INDEX IF NOT EXISTS "idx_criteria_set_few_shot_criteria_set" ON "criteria_set_few_shot_examples"("criteria_set_id");
        `);
        console.log('✅ criteria_set_few_shot_examples table ensured');
      } catch (err) {
        console.warn('⚠️ Failed to ensure criteria_set_few_shot_examples table:', err);
      }

      try {
        await client.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_name = 'users' AND column_name = 'is_anonymized'
            ) THEN
              ALTER TABLE "users"
                ADD COLUMN "is_anonymized" boolean DEFAULT false NOT NULL,
                ADD COLUMN "anonymized_at" timestamp,
                ADD COLUMN "anonymized_by" varchar;
            END IF;
          END $$;
        `);
        console.log('✅ users anonymization columns ensured');
      } catch (err) {
        console.warn('⚠️ Failed to ensure users anonymization columns:', err);
      }

      // ─── Tables that have no CREATE TABLE elsewhere in this migration ────────
      // These tables exist in the Drizzle schema but were originally created
      // outside the formal migration path.  Adding CREATE TABLE IF NOT EXISTS
      // here makes fresh deployments work and satisfies the schema-migration
      // coverage test (tests/server/schemaMigrationCoverage.test.ts).

      // user_personas – persona X user chat personas
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "user_personas" (
            "id" varchar(36) PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "creator_id" varchar(36) NOT NULL,
            "name" text NOT NULL,
            "description" text NOT NULL DEFAULT '',
            "greeting" text NOT NULL DEFAULT '',
            "avatar_url" text,
            "expressions" jsonb,
            "gender" varchar,
            "personality" jsonb,
            "tags" text[] DEFAULT '{}',
            "is_public" boolean NOT NULL DEFAULT false,
            "like_count" integer NOT NULL DEFAULT 0,
            "chat_count" integer NOT NULL DEFAULT 0,
            "created_at" timestamp NOT NULL DEFAULT now(),
            "updated_at" timestamp NOT NULL DEFAULT now()
          );
          CREATE INDEX IF NOT EXISTS "idx_user_personas_creator_id" ON "user_personas"("creator_id");
          CREATE INDEX IF NOT EXISTS "idx_user_personas_is_public" ON "user_personas"("is_public");
        `);
        console.log('✅ user_personas table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create user_personas table:', err);
      }

      // user_persona_likes – like records for user-created personas
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "user_persona_likes" (
            "user_id" varchar(36) NOT NULL,
            "persona_id" varchar(36) NOT NULL,
            "created_at" timestamp NOT NULL DEFAULT now(),
            CONSTRAINT "user_persona_likes_pk" PRIMARY KEY ("user_id", "persona_id")
          );
          CREATE INDEX IF NOT EXISTS "idx_user_persona_likes_persona_id" ON "user_persona_likes"("persona_id");
        `);
        console.log('✅ user_persona_likes table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create user_persona_likes table:', err);
      }

      // agent_sessions – sessions created via the public agent API
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "agent_sessions" (
            "id" varchar PRIMARY KEY NOT NULL,
            "agent_key_id" varchar NOT NULL REFERENCES "agent_api_keys"("id"),
            "organization_id" varchar NOT NULL,
            "external_user_id" varchar NOT NULL,
            "external_session_id" varchar,
            "persona_run_id" varchar,
            "scenario_id" text NOT NULL,
            "persona_id" text NOT NULL,
            "language" varchar(5) NOT NULL DEFAULT 'ko',
            "difficulty" integer NOT NULL DEFAULT 4,
            "status" varchar(20) NOT NULL DEFAULT 'active',
            "metadata" jsonb,
            "last_activity_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "expires_at" timestamp NOT NULL,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "ended_at" timestamp
          );
          CREATE INDEX IF NOT EXISTS "idx_agent_sessions_key_id" ON "agent_sessions"("agent_key_id");
          CREATE INDEX IF NOT EXISTS "idx_agent_sessions_org_id" ON "agent_sessions"("organization_id");
          CREATE INDEX IF NOT EXISTS "idx_agent_sessions_status" ON "agent_sessions"("status");
          CREATE INDEX IF NOT EXISTS "idx_agent_sessions_external_session"
            ON "agent_sessions"("organization_id", "external_session_id");
        `);
        console.log('✅ agent_sessions table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create agent_sessions table:', err);
      }

      // agent_play_links – single-use hosted play links (hashed tokens only)
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "agent_play_links" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "session_id" varchar NOT NULL,
            "agent_key_id" varchar NOT NULL REFERENCES "agent_api_keys"("id") ON DELETE CASCADE,
            "link_token_hash" varchar NOT NULL,
            "link_expires_at" timestamp NOT NULL,
            "redeemed_at" timestamp,
            "access_token_hash" varchar,
            "access_expires_at" timestamp,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE UNIQUE INDEX IF NOT EXISTS "idx_agent_play_links_link_hash" ON "agent_play_links"("link_token_hash");
          CREATE INDEX IF NOT EXISTS "idx_agent_play_links_access_hash" ON "agent_play_links"("access_token_hash");
          CREATE INDEX IF NOT EXISTS "idx_agent_play_links_session" ON "agent_play_links"("session_id");
        `);
        console.log('✅ agent_play_links table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create agent_play_links table:', err);
      }

      // agent_idempotency_keys – dedup store for agent API requests
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "agent_idempotency_keys" (
            "key" varchar NOT NULL,
            "agent_key_id" varchar NOT NULL REFERENCES "agent_api_keys"("id") ON DELETE CASCADE,
            "request_hash" varchar NOT NULL,
            "response_body" jsonb,
            "status_code" integer NOT NULL,
            "expires_at" timestamp NOT NULL,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "agent_idempotency_keys_pk" PRIMARY KEY ("key", "agent_key_id")
          );
          CREATE INDEX IF NOT EXISTS "idx_agent_idempotency_keys_expires"
            ON "agent_idempotency_keys"("expires_at");
        `);
        console.log('✅ agent_idempotency_keys table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create agent_idempotency_keys table:', err);
      }

      // agent_usage_daily – daily aggregated token/request usage per API key
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "agent_usage_daily" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "organization_id" varchar NOT NULL,
            "agent_key_id" varchar NOT NULL REFERENCES "agent_api_keys"("id"),
            "date" varchar(10) NOT NULL,
            "request_count" integer NOT NULL DEFAULT 0,
            "session_count" integer NOT NULL DEFAULT 0,
            "input_tokens" integer NOT NULL DEFAULT 0,
            "output_tokens" integer NOT NULL DEFAULT 0,
            "total_tokens" integer NOT NULL DEFAULT 0,
            "cached_tokens" integer NOT NULL DEFAULT 0,
            "error_count" integer NOT NULL DEFAULT 0,
            "avg_latency_ms" integer,
            "estimated_request_count" integer NOT NULL DEFAULT 0
          );
          CREATE UNIQUE INDEX IF NOT EXISTS "idx_agent_usage_daily_unique"
            ON "agent_usage_daily"("organization_id", "agent_key_id", "date");
          CREATE INDEX IF NOT EXISTS "idx_agent_usage_daily_org"
            ON "agent_usage_daily"("organization_id");
          CREATE INDEX IF NOT EXISTS "idx_agent_usage_daily_date"
            ON "agent_usage_daily"("date");
        `);
        console.log('✅ agent_usage_daily table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create agent_usage_daily table:', err);
      }

      // store_entitlement_audit_log – audit trail for entitlement revocations
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "store_entitlement_audit_log" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "entitlement_id" varchar NOT NULL,
            "org_id" varchar NOT NULL,
            "pack_id" varchar NOT NULL,
            "pack_name" varchar NOT NULL DEFAULT '',
            "action" varchar(50) NOT NULL DEFAULT 'revoke',
            "revoked_by" varchar,
            "stripe_refund_id" text,
            "reason" text,
            "revoked_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS "idx_entitlement_audit_org_id"
            ON "store_entitlement_audit_log"("org_id");
          CREATE INDEX IF NOT EXISTS "idx_entitlement_audit_pack_id"
            ON "store_entitlement_audit_log"("pack_id");
          CREATE INDEX IF NOT EXISTS "idx_entitlement_audit_revoked_at"
            ON "store_entitlement_audit_log"("revoked_at");
        `);
        console.log('✅ store_entitlement_audit_log table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create store_entitlement_audit_log table:', err);
      }

      // video_generation_jobs – persists background Veo clip generation jobs across server restarts
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "video_generation_jobs" (
            "job_id" varchar PRIMARY KEY NOT NULL,
            "persona_id" varchar NOT NULL,
            "clip_state" varchar NOT NULL,
            "gender" varchar NOT NULL DEFAULT 'male',
            "status" varchar NOT NULL DEFAULT 'pending',
            "result_data" jsonb,
            "error_message" text,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS "idx_video_generation_jobs_persona"
            ON "video_generation_jobs"("persona_id");
          CREATE INDEX IF NOT EXISTS "idx_video_generation_jobs_status"
            ON "video_generation_jobs"("status");
          CREATE INDEX IF NOT EXISTS "idx_video_generation_jobs_updated"
            ON "video_generation_jobs"("updated_at");
        `);
        console.log('✅ video_generation_jobs table created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create video_generation_jobs table:', err);
      }

      // model_video_override column on scenarios
      try {
        await client.query(`
          ALTER TABLE "scenarios"
            ADD COLUMN IF NOT EXISTS "model_video_override" varchar;
        `);
        console.log('✅ scenarios model_video_override column ensured');
      } catch (err) {
        console.warn('⚠️ Failed to add scenarios model_video_override column:', err);
      }

      // model_video_override column on mbti_personas (drop — no longer used)
      try {
        await client.query(`
          ALTER TABLE "mbti_personas"
            DROP COLUMN IF EXISTS "model_video_override";
        `);
        console.log('✅ mbti_personas model_video_override column dropped');
      } catch (err) {
        console.warn('⚠️ Failed to drop mbti_personas model_video_override column:', err);
      }

      // LMS integration tables (LTI 1.3 + SCORM 1.2 / 2004)
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "lms_lti_platforms" (
            "id" varchar PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
            "name" varchar(120) NOT NULL,
            "issuer" text NOT NULL,
            "client_id" varchar(255) NOT NULL,
            "deployment_id" varchar(255),
            "auth_login_url" text NOT NULL,
            "auth_token_url" text NOT NULL,
            "jwks_url" text NOT NULL,
            "organization_id" varchar,
            "default_scenario_id" varchar,
            "default_persona_id" varchar,
            "passing_score" integer NOT NULL DEFAULT 70,
            "allowed_origins" text[] NOT NULL DEFAULT '{}'::text[],
            "is_active" boolean NOT NULL DEFAULT true,
            "created_by" varchar REFERENCES "users"("id") ON DELETE SET NULL,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE UNIQUE INDEX IF NOT EXISTS "uq_lms_lti_platforms_issuer_client"
            ON "lms_lti_platforms"("issuer", "client_id");
          CREATE INDEX IF NOT EXISTS "idx_lms_lti_platforms_active"
            ON "lms_lti_platforms"("is_active");

          CREATE TABLE IF NOT EXISTS "lms_lti_keys" (
            "kid" varchar(64) PRIMARY KEY NOT NULL,
            "public_jwk" jsonb NOT NULL,
            "private_key_pem" text NOT NULL,
            "is_active" boolean NOT NULL DEFAULT true,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );

          CREATE TABLE IF NOT EXISTS "lms_lti_nonces" (
            "state" varchar(128) PRIMARY KEY NOT NULL,
            "nonce" varchar(128) NOT NULL,
            "platform_id" varchar NOT NULL REFERENCES "lms_lti_platforms"("id") ON DELETE CASCADE,
            "target_link_uri" text,
            "consumed_at" timestamp,
            "expires_at" timestamp NOT NULL,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS "idx_lms_lti_nonces_expires"
            ON "lms_lti_nonces"("expires_at");

          CREATE TABLE IF NOT EXISTS "lms_scorm_packages" (
            "id" varchar PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
            "name" varchar(160) NOT NULL,
            "scenario_id" varchar NOT NULL,
            "persona_id" varchar,
            "scorm_version" varchar(20) NOT NULL DEFAULT '1.2',
            "passing_score" integer NOT NULL DEFAULT 70,
            "language" varchar(16) NOT NULL DEFAULT 'ko',
            "difficulty" integer NOT NULL DEFAULT 2,
            "launch_secret" varchar(128) NOT NULL,
            "allowed_origins" text[] NOT NULL DEFAULT '{}'::text[],
            "organization_id" varchar,
            "is_active" boolean NOT NULL DEFAULT true,
            "created_by" varchar REFERENCES "users"("id") ON DELETE SET NULL,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS "idx_lms_scorm_packages_scenario"
            ON "lms_scorm_packages"("scenario_id");
          CREATE INDEX IF NOT EXISTS "idx_lms_scorm_packages_active"
            ON "lms_scorm_packages"("is_active");

          CREATE TABLE IF NOT EXISTS "lms_launches" (
            "id" varchar PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
            "protocol" varchar(20) NOT NULL,
            "platform_id" varchar REFERENCES "lms_lti_platforms"("id") ON DELETE SET NULL,
            "scorm_package_id" varchar REFERENCES "lms_scorm_packages"("id") ON DELETE SET NULL,
            "scenario_id" varchar NOT NULL,
            "persona_id" varchar NOT NULL,
            "scenario_run_id" varchar NOT NULL,
            "persona_run_id" varchar NOT NULL,
            "user_id" varchar NOT NULL,
            "launch_token_hash" varchar(64) NOT NULL,
            "launch_token_redeemed_at" timestamp,
            "access_token_hash" varchar(64),
            "access_expires_at" timestamp NOT NULL,
            "lms_user_id" varchar(255),
            "lms_user_name" varchar(255),
            "lms_user_email" varchar(255),
            "lms_context_id" varchar(255),
            "lms_resource_link_id" varchar(255),
            "ags_line_item_url" text,
            "ags_scopes" text[] NOT NULL DEFAULT '{}'::text[],
            "language" varchar(16) NOT NULL DEFAULT 'ko',
            "passing_score" integer NOT NULL DEFAULT 70,
            "allowed_origins" text[] NOT NULL DEFAULT '{}'::text[],
            "status" varchar(20) NOT NULL DEFAULT 'active',
            "score_raw" integer,
            "score_max" integer NOT NULL DEFAULT 100,
            "passed" boolean,
            "feedback_summary" text,
            "passback_status" varchar(24) NOT NULL DEFAULT 'pending',
            "passback_error" text,
            "passback_attempts" integer NOT NULL DEFAULT 0,
            "passback_sent_at" timestamp,
            "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "completed_at" timestamp
          );
          CREATE UNIQUE INDEX IF NOT EXISTS "uq_lms_launches_persona_run"
            ON "lms_launches"("persona_run_id");
          CREATE INDEX IF NOT EXISTS "idx_lms_launches_launch_token"
            ON "lms_launches"("launch_token_hash");
          CREATE INDEX IF NOT EXISTS "idx_lms_launches_access_token"
            ON "lms_launches"("access_token_hash");
          CREATE INDEX IF NOT EXISTS "idx_lms_launches_platform"
            ON "lms_launches"("platform_id");
          CREATE INDEX IF NOT EXISTS "idx_lms_launches_scorm_pkg"
            ON "lms_launches"("scorm_package_id");
          CREATE INDEX IF NOT EXISTS "idx_lms_launches_created"
            ON "lms_launches"("created_at");
        `);
        console.log('✅ LMS integration tables created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create LMS integration tables:', err);
      }

      // Administrator announcements and per-user read state
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "announcements" (
            "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "title" varchar(200) NOT NULL,
            "content" text NOT NULL,
            "created_by" varchar REFERENCES "users"("id") ON DELETE SET NULL,
            "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
            "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
          );
          CREATE INDEX IF NOT EXISTS "idx_announcements_created_at" ON "announcements" ("created_at");

          CREATE TABLE IF NOT EXISTS "announcement_reads" (
            "announcement_id" varchar NOT NULL REFERENCES "announcements"("id") ON DELETE CASCADE,
            "user_id" varchar NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
            "read_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
            PRIMARY KEY ("announcement_id", "user_id")
          );
        `);
        console.log('✅ announcements tables created/verified');
      } catch (err) {
        console.warn('⚠️ Failed to create announcements tables:', err);
      }

      console.log('✅ Database migrations completed successfully');
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Migration error:', error);
    throw error;
  } finally {
    await pool.end();
  }
}
