import {
  pgTable,
  index,
  integer,
  varchar,
  timestamp,
  numeric,
} from "drizzle-orm/pg-core";
import { organizations } from "./users";

export const coachGatewayUsage = pgTable(
  "coach_gateway_usage",
  {
    id: varchar("id").primaryKey(),
    org: varchar("org")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    feature: varchar("feature").notNull(),
    model: varchar("model").notNull(),
    destination: varchar("destination").notNull(),
    state: varchar("state").notNull().default("pending"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    masked: integer("masked").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    costUsd: numeric("cost_usd", { precision: 20, scale: 9 }),
  },
  (t) => [index("coach_gateway_org_time").on(t.org, t.startedAt)],
);
