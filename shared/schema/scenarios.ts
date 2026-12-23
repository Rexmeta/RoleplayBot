import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, timestamp, jsonb, boolean, index, uniqueIndex, doublePrecision } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { categories, users, organizations } from "./users";
import type { PersonaSelection, StrategyChoice, SequenceAnalysis } from "./types";

export const simulationHarnessSchema = z.object({
  affectiveAxes: z.array(z.string()).optional(),
  toolPolicy: z.object({
    npcAffectiveStateDelta: z.object({
      maxCallsPerTurn: z.number().int().min(1).max(10).optional(),
      maxDeltaPerCall: z.number().min(1).max(100).optional(),
    }).optional(),
    triggerIncident: z.object({
      allowedTypes: z.array(z.string()).optional(),
      cooldownOverride: z.object({
        globalCooldownSec: z.number().min(0).optional(),
        perTypeCooldownSec: z.number().min(0).optional(),
      }).optional(),
      cooldowns: z.record(z.string(), z.object({
        globalCooldownSec: z.number().min(0).optional(),
        perTypeCooldownSec: z.number().min(0).optional(),
      })).optional(),
    }).optional(),
    updateScenarioState: z.object({
      enabled: z.boolean().optional(),
    }).optional(),
  }).optional(),
  preferredSignals: z.record(z.string(), z.string()).optional(),
});

export type SimulationHarness = z.infer<typeof simulationHarnessSchema>;

export type ConditionOperator = 'gte' | 'lte' | 'gt' | 'lt' | 'eq';

// ─── PlayerConstraints ────────────────────────────────────────────────────────

export interface PlayerConstraints {
  authorityLevel?: string;
  canOffer?: string[];
  cannotOffer?: string[];
  requiredBehaviors?: string[];
  forbiddenBehaviors?: string[];
}

export const playerConstraintsSchema: z.ZodType<PlayerConstraints> = z.object({
  authorityLevel: z.string().optional(),
  canOffer: z.array(z.string()).optional(),
  cannotOffer: z.array(z.string()).optional(),
  requiredBehaviors: z.array(z.string()).optional(),
  forbiddenBehaviors: z.array(z.string()).optional(),
});

// ─── NpcBehaviorHarness ───────────────────────────────────────────────────────

export interface NpcBehaviorHarnessTrigger {
  keyword: string;
  /** relational.trust delta — positive builds trust, negative damages it */
  relationalTrustDelta?: number;
  /** affective.intensity delta — positive raises intensity/anger, negative calms */
  affectiveIntensityDelta?: number;
  description?: string;
}

export interface NpcBehaviorHarness {
  negotiationBounds?: {
    /** Minimum relational.trust score for NPC to yield/concede (0–100) */
    minRelationalTrustToYield?: number;
    /** Maximum affective.intensity before NPC walks out (0–100) */
    maxAffectiveIntensityBeforeWalkout?: number;
    maxPatienceTurns?: number;
  };
  trustTriggers?: NpcBehaviorHarnessTrigger[];
  escalationTriggers?: NpcBehaviorHarnessTrigger[];
}

const npcBehaviorHarnessTriggerSchema = z.object({
  keyword: z.string().min(1),
  relationalTrustDelta: z.number().optional(),
  affectiveIntensityDelta: z.number().optional(),
  description: z.string().optional(),
});

export const npcBehaviorHarnessSchema: z.ZodType<NpcBehaviorHarness> = z.object({
  negotiationBounds: z.object({
    minRelationalTrustToYield: z.number().min(0).max(100).optional(),
    maxAffectiveIntensityBeforeWalkout: z.number().min(0).max(100).optional(),
    maxPatienceTurns: z.number().int().positive().optional(),
  }).optional(),
  trustTriggers: z.array(npcBehaviorHarnessTriggerSchema).optional(),
  escalationTriggers: z.array(npcBehaviorHarnessTriggerSchema).optional(),
});

// ─── DifficultyProfile ────────────────────────────────────────────────────────

export interface DifficultyProfile {
  npcPatience?: number;
  hintFrequency?: number;
  incidentProbability?: number;
  passThreshold?: number;
}

export const difficultyProfileSchema: z.ZodType<DifficultyProfile> = z.object({
  npcPatience: z.number().min(1).max(10).optional(),
  hintFrequency: z.number().min(0).max(1).optional(),
  incidentProbability: z.number().min(0).max(2).optional(),
  passThreshold: z.number().min(0).max(100).optional(),
});

// ─── EvaluationHarness ────────────────────────────────────────────────────────

export type EvaluationDimensionKey = 'clarity' | 'empathy' | 'logic' | 'ownership' | 'actionPlan';

export interface EvaluationHarnessDimension {
  key: EvaluationDimensionKey;
  weight: number;
  scenarioSpecificDefinition?: string;
  positiveSignals?: string[];
  negativeSignals?: string[];
}

export interface PassingRule {
  minAverageScore: number;
  requiredDimensions?: { key: EvaluationDimensionKey; minScore: number }[];
}

export interface EvaluationHarness {
  dimensions?: EvaluationHarnessDimension[];
  passingRule?: PassingRule;
}

export const evaluationHarnessDimensionSchema = z.object({
  key: z.enum(['clarity', 'empathy', 'logic', 'ownership', 'actionPlan']),
  weight: z.number().min(0).max(10),
  scenarioSpecificDefinition: z.string().optional(),
  positiveSignals: z.array(z.string()).optional(),
  negativeSignals: z.array(z.string()).optional(),
});

export const passingRuleSchema = z.object({
  minAverageScore: z.number().min(0).max(100),
  requiredDimensions: z.array(z.object({
    key: z.enum(['clarity', 'empathy', 'logic', 'ownership', 'actionPlan']),
    minScore: z.number().min(0).max(100),
  })).optional(),
});

export const evaluationHarnessSchema: z.ZodType<EvaluationHarness> = z.object({
  dimensions: z.array(evaluationHarnessDimensionSchema).optional(),
  passingRule: passingRuleSchema.optional(),
});

// ─── TerminationRules ─────────────────────────────────────────────────────────

export type TerminationOutcome = 'success' | 'failure' | 'timeout';

export interface TerminationConditionGroup {
  /** Cognitive layer conditions on NpcAffectiveState.cognitive fields */
  cognitive?: Partial<Record<'confusion' | 'load', { operator: ConditionOperator; value: number }>>;
  /** Relational layer conditions on NpcAffectiveState.relational fields */
  relational?: Partial<Record<'trust' | 'rapport', { operator: ConditionOperator; value: number }>>;
  /** Motivational layer conditions on NpcAffectiveState.motivational fields */
  motivational?: Partial<Record<'interest' | 'cooperativeness', { operator: ConditionOperator; value: number }>>;
  currentScore?: { operator: ConditionOperator; value: number };
  stage?: string;
  totalTurns?: { operator: ConditionOperator; value: number };
  consecutiveTurnsBelow?: { scoreThreshold: number; turns: number };
  logic?: 'all' | 'any';
}

export interface TerminationRules {
  success?: TerminationConditionGroup;
  failure?: TerminationConditionGroup;
  timeout?: { maxTurns?: number; maxTimeSec?: number };
}

const npcEmotionConditionSchema = z.object({
  operator: z.enum(['gte', 'lte', 'gt', 'lt', 'eq']),
  value: z.number(),
});

const terminationConditionGroupSchema: z.ZodType<TerminationConditionGroup> = z.object({
  cognitive: z.object({
    confusion: npcEmotionConditionSchema.optional(),
    load: npcEmotionConditionSchema.optional(),
  }).optional(),
  relational: z.object({
    trust: npcEmotionConditionSchema.optional(),
    rapport: npcEmotionConditionSchema.optional(),
  }).optional(),
  motivational: z.object({
    interest: npcEmotionConditionSchema.optional(),
    cooperativeness: npcEmotionConditionSchema.optional(),
  }).optional(),
  currentScore: z.object({
    operator: z.enum(['gte', 'lte', 'gt', 'lt', 'eq']),
    value: z.number(),
  }).optional(),
  stage: z.string().optional(),
  totalTurns: z.object({
    operator: z.enum(['gte', 'lte', 'gt', 'lt', 'eq']),
    value: z.number(),
  }).optional(),
  consecutiveTurnsBelow: z.object({
    scoreThreshold: z.number(),
    turns: z.number().int().positive(),
  }).optional(),
  logic: z.enum(['all', 'any']).optional(),
});

export const terminationRulesSchema: z.ZodType<TerminationRules> = z.object({
  success: terminationConditionGroupSchema.optional(),
  failure: terminationConditionGroupSchema.optional(),
  timeout: z.object({
    maxTurns: z.number().int().positive().optional(),
    maxTimeSec: z.number().positive().optional(),
  }).optional(),
});

export interface ExitCondition {
  type: 'turn_count' | 'turn_score' | 'npc_emotion';
  metric?: string;
  operator: ConditionOperator;
  value: number;
  windowTurns?: number;
}

export interface FlowStage {
  id: string;
  goal: string;
  exitConditions: ExitCondition[];
  exitConditionsLogic?: 'all' | 'any';
  nextStage: string;
}

export interface FlowGraph {
  stages: FlowStage[];
}

export interface SwitchCondition {
  metric: string;
  operator: ConditionOperator;
  value: number;
  consecutiveTurns?: number;
}

export interface SwitchRule {
  id: string;
  targetPersonaIndex: number;
  conditions: SwitchCondition[];
  reason: string;
  lockAfterSwitch?: boolean;
}

export interface PersonaSwitchRules {
  rules: SwitchRule[];
}

export const exitConditionSchema: z.ZodType<ExitCondition> = z.object({
  type: z.enum(['turn_count', 'turn_score', 'npc_emotion']),
  metric: z.string().optional(),
  operator: z.enum(['gte', 'lte', 'gt', 'lt', 'eq']),
  value: z.number(),
  windowTurns: z.number().int().positive().optional(),
});

export const flowStageSchema: z.ZodType<FlowStage> = z.object({
  id: z.string().min(1),
  goal: z.string().min(1),
  exitConditions: z.array(exitConditionSchema),
  exitConditionsLogic: z.enum(['all', 'any']).optional(),
  nextStage: z.string().min(1),
});

export const flowGraphSchema: z.ZodType<FlowGraph> = z.object({
  stages: z.array(flowStageSchema).min(1),
});

export const switchConditionSchema: z.ZodType<SwitchCondition> = z.object({
  metric: z.string().min(1),
  operator: z.enum(['gte', 'lte', 'gt', 'lt', 'eq']),
  value: z.number(),
  consecutiveTurns: z.number().int().positive().optional(),
});

export const switchRuleSchema: z.ZodType<SwitchRule> = z.object({
  id: z.string().min(1),
  targetPersonaIndex: z.number().int().min(0),
  conditions: z.array(switchConditionSchema).min(1),
  reason: z.string().min(1),
  lockAfterSwitch: z.boolean().optional(),
});

export const personaSwitchRulesSchema: z.ZodType<PersonaSwitchRules> = z.object({
  rules: z.array(switchRuleSchema).min(1),
});

export const scenarios = pgTable("scenarios", {
  id: varchar("id").primaryKey(),
  organizationId: varchar("organization_id").references(() => organizations.id, { onDelete: 'cascade' }),
  contentxPackageId: varchar("contentx_package_id"),
  contentxVersion: varchar("contentx_version"),
  contentxScenarioKey: varchar("contentx_scenario_key"),
  contentxPublishedAt: timestamp("contentx_published_at"),
  contentxContentHash: varchar("contentx_content_hash", { length: 128 }),
  title: text("title").notNull(),
  description: text("description").notNull(),
  sourceLocale: varchar("source_locale", { length: 10 }).notNull().default('ko'),
  difficulty: integer("difficulty").notNull().default(4),
  estimatedTime: text("estimated_time"),
  skills: text("skills").array(),
  categoryId: varchar("category_id").references(() => categories.id),
  image: text("image"),
  imagePrompt: text("image_prompt"),
  introVideoUrl: text("intro_video_url"),
  introVideoMode: text("intro_video_mode").$type<'none' | 'default' | 'custom'>().default('none'),
  modelVideoOverride: varchar("model_video_override"),
  videoPrompt: text("video_prompt"),
  objectiveType: text("objective_type"),
  context: jsonb("context").$type<{
    situation: string;
    timeline: string;
    stakes: string;
    playerRole: {
      position: string;
      department: string;
      experience: string;
      responsibility: string;
    };
  }>(),
  objectives: text("objectives").array(),
  successCriteria: jsonb("success_criteria").$type<{
    optimal: string;
    good: string;
    acceptable: string;
    failure: string;
  }>(),
  personas: jsonb("personas").$type<Array<{
    id: string;
    name: string;
    /** 시나리오 원본 언어 외의 언어에서 표시하는 영어 이름 */
    nameEn?: string;
    department: string;
    position: string;
    experience: string;
    personaRef: string;
    stance: string;
    goal: string;
    tradeoff: string;
    gender?: string;
    mbti?: string;
    isPrimary?: boolean;
    triggerHints?: string[];
    entryLine?: string;
    voiceId?: string | null;
    npcBehaviorHarness?: NpcBehaviorHarness;
    culture?: import("../cultureMap").ActorCulture;
  }>>(),
  recommendedFlow: text("recommended_flow").array(),
  flowGraph: jsonb("flow_graph").$type<FlowGraph>(),
  personaSwitchRules: jsonb("persona_switch_rules").$type<PersonaSwitchRules>(),
  evaluationCriteriaSetId: varchar("evaluation_criteria_set_id"),
  targetDurationMinutes: integer("target_duration_minutes").notNull().default(7),
  targetTurns: integer("target_turns").notNull().default(10),
  minValidTurns: integer("min_valid_turns").notNull().default(4),
  evaluationHarness: jsonb("evaluation_harness").$type<EvaluationHarness>(),
  terminationRules: jsonb("termination_rules").$type<TerminationRules>(),
  playerConstraints: jsonb("player_constraints").$type<PlayerConstraints>(),
  difficultyProfile: jsonb("difficulty_profile").$type<DifficultyProfile>(),
  personaSwitchMode: varchar("persona_switch_mode", { length: 20 }).$type<'replace' | 'join' | 'none'>(),
  simulationHarness: jsonb("simulation_harness").$type<SimulationHarness>(),
  analyticsSpec: jsonb("analytics_spec").$type<AnalyticsSpec>(),
  storeListed: boolean("store_listed").notNull().default(false),
  storePriceUsd: doublePrecision("store_price_usd"),
  storePackId: varchar("store_pack_id"),
  isDemo: boolean("is_demo").notNull().default(false),
  isPublic: boolean("is_public").notNull().default(false),
  // Scenarios offered to every external-service API key regardless of organization permissions.
  isExternalPublic: boolean("is_external_public").notNull().default(false),
  authoredByAgent: jsonb("authored_by_agent").$type<{ agentKeyId: string; agentKeyName: string; ownerUserId: string }>(),
  useVideoAvatar: boolean("use_video_avatar").notNull().default(false),
  isDeleted: boolean("is_deleted").notNull().default(false),
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_scenarios_category_id").on(table.categoryId),
  index("idx_scenarios_difficulty").on(table.difficulty),
  index("idx_scenarios_is_deleted").on(table.isDeleted),
  index("idx_scenarios_contentx_lookup").on(table.organizationId, table.contentxPackageId, table.contentxVersion),
  uniqueIndex("uniq_scenarios_contentx_identity").on(
    table.organizationId,
    table.contentxPackageId,
    table.contentxVersion,
    table.contentxScenarioKey,
  ),
]);

export const scenarioVersions = pgTable("scenario_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  scenarioId: varchar("scenario_id").notNull().references(() => scenarios.id),
  version: integer("version").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("published").$type<'draft' | 'published' | 'archived'>(),
  contentSnapshot: jsonb("content_snapshot").notNull(),
  evaluationHarnessSnapshot: jsonb("evaluation_harness_snapshot").$type<EvaluationHarness>(),
  publishedAt: timestamp("published_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  publishedBy: varchar("published_by").references(() => users.id),
}, (table) => [
  index("idx_scenario_versions_scenario_id").on(table.scenarioId),
  index("idx_scenario_versions_status").on(table.status),
]);

export const insertScenarioVersionSchema = createInsertSchema(scenarioVersions).omit({
  id: true,
  publishedAt: true,
});
export type InsertScenarioVersion = z.infer<typeof insertScenarioVersionSchema>;
export type ScenarioVersion = typeof scenarioVersions.$inferSelect;

export const scenarioRuns = pgTable("scenario_runs", {
  gatewayOrgId: varchar("gateway_org_id").references(() => organizations.id, { onDelete: "set null" }),
  competencyBinding: jsonb("competency_binding").$type<import("../competency").Binding>(),
  reviewOrgId: varchar("review_org_id").references(() => organizations.id, { onDelete: "set null" }),
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  scenarioId: text("scenario_id").notNull(),
  scenarioName: text("scenario_name").notNull(),
  scenarioVersionId: varchar("scenario_version_id").references(() => scenarioVersions.id),
  scenarioSnapshot: jsonb("scenario_snapshot"),
  evaluationHarnessSnapshot: jsonb("evaluation_harness_snapshot").$type<EvaluationHarness>(),
  attemptNumber: integer("attempt_number").notNull(),
  status: text("status").notNull().default("in_progress"),
  totalScore: integer("total_score"),
  difficulty: integer("difficulty").notNull().default(2),
  mode: text("mode").notNull().default("text"),
  conversationOrder: jsonb("conversation_order").$type<string[]>(),
  personaSelections: jsonb("persona_selections").$type<PersonaSelection[]>(),
  strategyChoices: jsonb("strategy_choices").$type<StrategyChoice[]>(),
  sequenceAnalysis: jsonb("sequence_analysis").$type<SequenceAnalysis>(),
  strategyReflection: text("strategy_reflection"),
  startedAt: timestamp("started_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("idx_scenario_runs_user_id").on(table.userId),
  index("idx_scenario_runs_scenario_id").on(table.scenarioId),
]);

export const insertScenarioSchema = createInsertSchema(scenarios).omit({
  isDeleted: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertScenario = z.infer<typeof insertScenarioSchema>;
export type Scenario = typeof scenarios.$inferSelect;

export const insertScenarioRunSchema = createInsertSchema(scenarioRuns).omit({
  gatewayOrgId: true,
  competencyBinding: true,
  reviewOrgId: true,
  id: true,
  startedAt: true,
  completedAt: true,
});
export type InsertScenarioRun = z.infer<typeof insertScenarioRunSchema>;
export type ScenarioRun = typeof scenarioRuns.$inferSelect;

// ─── AnalyticsSpec ────────────────────────────────────────────────────────────

/**
 * Analytics tracked-metric keys.
 * NOTE: 'angerMax', 'trustMin', 'trustMax', 'trustAverage', 'angerAverage' are
 * derived aliases from the affective layer (affective.intensity and relational.trust)
 * and are computed at report generation time — they do not exist as separate state fields.
 */
export const TRACKED_METRICS = [
  'angerMax', 'trustMin', 'trustMax', 'trustAverage', 'angerAverage',
  'empathyAverage', 'escalationCount', 'interruptionCount',
  'timeToResolution', 'totalTurns', 'turnsToFirstActionPlan',
] as const;

export type TrackedMetricKey = typeof TRACKED_METRICS[number];

export const REPORT_SECTIONS = [
  'scoreOverview', 'criticalMoments', 'simulationReplay', 'practiceGuide',
  'developmentPlan', 'strategy', 'conversation', 'metricSnapshot',
] as const;

export type ReportSectionKey = typeof REPORT_SECTIONS[number];

export interface AnalyticsSpec {
  trackedMetrics?: TrackedMetricKey[];
  reportSections?: ReportSectionKey[];
  benchmarkGroup?: string;
}

export const analyticsSpecSchema: z.ZodType<AnalyticsSpec> = z.object({
  trackedMetrics: z.array(z.enum(TRACKED_METRICS)).optional(),
  reportSections: z.array(z.enum(REPORT_SECTIONS)).optional(),
  benchmarkGroup: z.string().optional(),
});

export type ScenarioStats = {
  scenarioId: string;
  completionCount: number;
  averageScore: number | null;
};

// ─── ScenarioOverride ─────────────────────────────────────────────────────────

export interface ScenarioOverrideData {
  terminology?: Record<string, string>;
  policyConstraints?: string[];
  forbiddenPhrases?: string[];
  evaluationWeights?: Record<string, number>;
  customIncidents?: string[];
}

const overrideText = z.string().trim().min(1).max(1000);
const overrideList = z.array(overrideText).max(30).transform(items => Array.from(new Set(items)));
export const scenarioOverrideDataSchema: z.ZodType<ScenarioOverrideData> = z.object({
  terminology: z.record(z.string(), z.string()).superRefine((terms, ctx) => {
    const seen = new Set<string>();
    for (const key of Object.keys(terms)) {
      const trimmed = key.trim();
      if (seen.has(trimmed) || ["__proto__", "constructor", "prototype"].includes(trimmed)) {
        ctx.addIssue({ code: "custom", message: "중복되거나 사용할 수 없는 용어 키입니다" });
      }
      seen.add(trimmed);
    }
  }).pipe(z.record(z.string().trim().min(1).max(100), overrideText))
    .superRefine((terms, ctx) => {
      if (Object.keys(terms).length > 50) ctx.addIssue({ code: "custom", message: "용어는 최대 50개입니다" });
    }).optional(),
  policyConstraints: overrideList.optional(),
  forbiddenPhrases: overrideList.optional(),
  // Actual key membership is checked against the bound rubric by the server.
  evaluationWeights: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/),
    z.number().finite().min(0).max(10)).optional(),
  customIncidents: overrideList.optional(),
}).strict().superRefine((value, ctx) => {
  if (new TextEncoder().encode(JSON.stringify(value)).length > 32768) {
    ctx.addIssue({ code: "custom", message: "Override 요청은 32KB 이하여야 합니다" });
  }
});

/** Actual rubric membership is contextual, not a hardcoded simulation enum. */
export function scenarioOverrideSchemaForDimensions(keys: readonly string[]) {
  const allowed = new Set(keys);
  return scenarioOverrideDataSchema.superRefine((value, ctx) => {
    for (const key of Object.keys(value.evaluationWeights ?? {})) {
      if (!allowed.has(key)) ctx.addIssue({ code: "custom", path: ["evaluationWeights", key], message: `적용 불가 평가항목: ${key}` });
    }
  });
}

export const scenarioOverrides = pgTable("scenario_overrides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  scenarioId: varchar("scenario_id").notNull().references(() => scenarios.id, { onDelete: 'cascade' }),
  override: jsonb("override").notNull().$type<ScenarioOverrideData>(),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_scenario_overrides_org_id").on(table.organizationId),
  index("idx_scenario_overrides_scenario_id").on(table.scenarioId),
  uniqueIndex("uniq_scenario_overrides_org_scenario").on(table.organizationId, table.scenarioId),
]);

export const insertScenarioOverrideSchema = createInsertSchema(scenarioOverrides).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertScenarioOverride = z.infer<typeof insertScenarioOverrideSchema>;
export type ScenarioOverride = typeof scenarioOverrides.$inferSelect;
