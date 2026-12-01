import { sql } from "drizzle-orm";
import { pgTable, varchar, text, integer, timestamp, index } from "drizzle-orm/pg-core";
import { users } from "./users";

export const INTEGRATION_DEVELOPER_STATUSES = ["pending", "approved", "rejected", "suspended"] as const;
export type IntegrationDeveloperStatus = typeof INTEGRATION_DEVELOPER_STATUSES[number];

// Scopes a self-service integration developer key may carry. Authoring, messaging and webhook scopes stay admin-issued.
export const INTEGRATION_DEVELOPER_SCOPES = [
  "scenarios:read",
  "personas:read",
  "sessions:create",
  "sessions:read",
] as const;

export const integrationDevelopers = pgTable("integration_developers", {
  userId: varchar("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  serviceName: varchar("service_name", { length: 100 }).notNull(),
  purpose: text("purpose").notNull().default(""),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  allowedScenarioIds: text("allowed_scenario_ids").array().notNull().default(sql`'{}'::text[]`),
  maxActiveKeys: integer("max_active_keys").notNull().default(3),
  reviewedByUserId: varchar("reviewed_by_user_id").references(() => users.id),
  reviewedAt: timestamp("reviewed_at"),
  reviewNote: text("review_note"),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_integration_developers_status").on(table.status),
]);

export type IntegrationDeveloper = typeof integrationDevelopers.$inferSelect;
