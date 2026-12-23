import {
  pgTable,
  jsonb,
  uniqueIndex,
  integer,
  varchar,
  text,
  timestamp,
  boolean,
  index,
} from "drizzle-orm/pg-core";
import type { CoachVerdict, TaskKind } from "../skillsCoach";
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
  (t) => [
    index("coach_attempt_source").on(t.feedbackId, t.owner, t.createdAt),
    index("coach_attempt_owner_org").on(t.owner, t.org),
  ],
);

export const coachTasks = pgTable(
  "coach_tasks",
  {
    id: varchar("id").primaryKey(),
    attemptId: varchar("attempt_id")
      .notNull()
      .references(() => coachAttempts.id, { onDelete: "cascade" }),
    kind: text("kind").$type<TaskKind>().notNull(),
    sceneId: text("scene_id").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    answer: text("answer"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    lease: varchar("lease"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    calls: integer("calls").notNull().default(0),
    result: jsonb("result").$type<CoachVerdict>(),
  },
  (t) => [uniqueIndex("coach_task_per_attempt").on(t.attemptId, t.kind)],
);
