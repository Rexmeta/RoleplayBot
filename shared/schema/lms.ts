import { sql } from "drizzle-orm";
import {
  pgTable,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { users } from "./users";

export const LMS_PROTOCOLS = ["lti13", "scorm12", "scorm2004"] as const;
export type LmsProtocol = (typeof LMS_PROTOCOLS)[number];

export const SCORM_VERSIONS = ["1.2", "2004_3rd", "2004_4th"] as const;
export type ScormVersion = (typeof SCORM_VERSIONS)[number];

export const LMS_PASSBACK_STATUSES = ["pending", "sent", "failed", "not_applicable"] as const;
export type LmsPassbackStatus = (typeof LMS_PASSBACK_STATUSES)[number];

/**
 * Registered LTI 1.3 LMS Platforms (Canvas, Moodle, Blackboard, Brightspace, etc.).
 */
export const lmsLtiPlatforms = pgTable("lms_lti_platforms", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 120 }).notNull(),
  issuer: text("issuer").notNull(),
  clientId: varchar("client_id", { length: 255 }).notNull(),
  deploymentId: varchar("deployment_id", { length: 255 }),
  authLoginUrl: text("auth_login_url").notNull(),
  authTokenUrl: text("auth_token_url").notNull(),
  jwksUrl: text("jwks_url").notNull(),
  organizationId: varchar("organization_id"),
  defaultScenarioId: varchar("default_scenario_id"),
  defaultPersonaId: varchar("default_persona_id"),
  passingScore: integer("passing_score").notNull().default(70),
  allowedOrigins: text("allowed_origins").array().notNull().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("uq_lms_lti_platforms_issuer_client").on(table.issuer, table.clientId),
  index("idx_lms_lti_platforms_active").on(table.isActive),
]);

/**
 * Tool-side RSA-2048 signing keys exposed via GET /api/lms/lti/jwks and used for
 * OAuth2 client_assertion JWTs when sending LTI AGS scores back to LMS platforms.
 */
export const lmsLtiKeys = pgTable("lms_lti_keys", {
  kid: varchar("kid", { length: 64 }).primaryKey(),
  publicJwk: jsonb("public_jwk").notNull(),
  privateKeyPem: text("private_key_pem").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

/**
 * Short-lived OIDC login state + nonce records for LTI 1.3 CSRF & replay protection.
 */
export const lmsLtiNonces = pgTable("lms_lti_nonces", {
  state: varchar("state", { length: 128 }).primaryKey(),
  nonce: varchar("nonce", { length: 128 }).notNull(),
  platformId: varchar("platform_id").notNull().references(() => lmsLtiPlatforms.id, { onDelete: "cascade" }),
  targetLinkUri: text("target_link_uri"),
  consumedAt: timestamp("consumed_at"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_lms_lti_nonces_expires").on(table.expiresAt),
]);

/**
 * SCORM 1.2 / SCORM 2004 export configurations. Each package has a unique signed
 * launch secret embedded in the downloaded ZIP's runtime bridge.
 */
export const lmsScormPackages = pgTable("lms_scorm_packages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 160 }).notNull(),
  scenarioId: varchar("scenario_id").notNull(),
  personaId: varchar("persona_id"),
  scormVersion: varchar("scorm_version", { length: 20 }).notNull().default("1.2"),
  passingScore: integer("passing_score").notNull().default(70),
  language: varchar("language", { length: 16 }).notNull().default("ko"),
  difficulty: integer("difficulty").notNull().default(2),
  launchSecret: varchar("launch_secret", { length: 128 }).notNull(),
  allowedOrigins: text("allowed_origins").array().notNull().default(sql`'{}'::text[]`),
  organizationId: varchar("organization_id"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_lms_scorm_packages_scenario").on(table.scenarioId),
  index("idx_lms_scorm_packages_active").on(table.isActive),
]);

/**
 * Unified LMS launch & real-time grade-passback ledger for both LTI 1.3 and SCORM.
 */
export const lmsLaunches = pgTable("lms_launches", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  protocol: varchar("protocol", { length: 20 }).notNull(), // 'lti13' | 'scorm12' | 'scorm2004'
  platformId: varchar("platform_id").references(() => lmsLtiPlatforms.id, { onDelete: "set null" }),
  scormPackageId: varchar("scorm_package_id").references(() => lmsScormPackages.id, { onDelete: "set null" }),
  scenarioId: varchar("scenario_id").notNull(),
  personaId: varchar("persona_id").notNull(),
  scenarioRunId: varchar("scenario_run_id").notNull(),
  personaRunId: varchar("persona_run_id").notNull(),
  userId: varchar("user_id").notNull(),
  launchTokenHash: varchar("launch_token_hash", { length: 64 }).notNull(),
  launchTokenRedeemedAt: timestamp("launch_token_redeemed_at"),
  accessTokenHash: varchar("access_token_hash", { length: 64 }),
  accessExpiresAt: timestamp("access_expires_at").notNull(),
  lmsUserId: varchar("lms_user_id", { length: 255 }),
  lmsUserName: varchar("lms_user_name", { length: 255 }),
  lmsUserEmail: varchar("lms_user_email", { length: 255 }),
  lmsContextId: varchar("lms_context_id", { length: 255 }),
  lmsResourceLinkId: varchar("lms_resource_link_id", { length: 255 }),
  agsLineItemUrl: text("ags_line_item_url"),
  agsScopes: text("ags_scopes").array().notNull().default(sql`'{}'::text[]`),
  language: varchar("language", { length: 16 }).notNull().default("ko"),
  passingScore: integer("passing_score").notNull().default(70),
  allowedOrigins: text("allowed_origins").array().notNull().default(sql`'{}'::text[]`),
  status: varchar("status", { length: 20 }).notNull().default("active"), // 'active' | 'completed'
  scoreRaw: integer("score_raw"), // 0..100 normalized
  scoreMax: integer("score_max").notNull().default(100),
  passed: boolean("passed"),
  feedbackSummary: text("feedback_summary"),
  passbackStatus: varchar("passback_status", { length: 24 }).notNull().default("pending"),
  passbackError: text("passback_error"),
  passbackAttempts: integer("passback_attempts").notNull().default(0),
  passbackSentAt: timestamp("passback_sent_at"),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  completedAt: timestamp("completed_at"),
}, (table) => [
  uniqueIndex("uq_lms_launches_persona_run").on(table.personaRunId),
  index("idx_lms_launches_launch_token").on(table.launchTokenHash),
  index("idx_lms_launches_access_token").on(table.accessTokenHash),
  index("idx_lms_launches_platform").on(table.platformId),
  index("idx_lms_launches_scorm_pkg").on(table.scormPackageId),
  index("idx_lms_launches_created").on(table.createdAt),
]);

export type LmsLtiPlatform = typeof lmsLtiPlatforms.$inferSelect;
export type LmsLtiKey = typeof lmsLtiKeys.$inferSelect;
export type LmsScormPackage = typeof lmsScormPackages.$inferSelect;
export type LmsLaunch = typeof lmsLaunches.$inferSelect;
