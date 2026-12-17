import {
  pgTable,
  varchar,
  text,
  timestamp,
  boolean,
  index,
} from "drizzle-orm/pg-core";
import { users, organizations } from "./users";
import { feedbacks } from "./feedback";

export const coachAttempts = pgTable(
  "coach_attempts",
  {
    id: varchar("id").primaryKey(),
    owner: varchar("owner")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    org: varchar("org")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    feedbackId: varchar("feedback_id")
      .notNull()
      .references(() => feedbacks.id, { onDelete: "cascade" }),
    revision: text("revision").notNull(),
    key: text("skill_key").notNull(),
    answer: text("answer").notNull(),
    hinted: boolean("hinted").notNull(),
    reply: text("reply"),
    status: text("status").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("coach_attempt_source").on(t.feedbackId, t.owner, t.createdAt)],
);
