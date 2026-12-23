import {
  pgTable,
  varchar,
  integer,
  timestamp,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organizations } from "./users";
import type { CompetencyRow } from "../competency";
export const competencyVersions = pgTable(
  "competency_versions",
  {
    id: varchar("id").primaryKey(),
    org: varchar("org")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    base: integer("base").notNull(),
    title: varchar("title").notNull(),
    rows: jsonb("rows").$type<CompetencyRow[]>().notNull(),
    author: varchar("author").notNull(),
    approvedBy: varchar("approved_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("competency_org_version").on(t.org, t.version)],
);
