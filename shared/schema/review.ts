import { pgTable, varchar, timestamp, primaryKey } from "drizzle-orm/pg-core";
import { organizations, users } from "./users";
import { scenarios } from "./scenarios";

// Explicit reviewer assignments cover only assessments started during the grant.
export const assessmentReviewers = pgTable(
  "assessment_reviewers",
  {
    org: varchar("org")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    reviewer: varchar("reviewer")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scenario: varchar("scenario")
      .notNull()
      .references(() => scenarios.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.org, t.reviewer, t.scenario] })],
);
