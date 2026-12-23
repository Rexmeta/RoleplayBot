// Read-only mappings. Provisioned by migrations/20261221_hrd_impact.sql.
import {
  pgTable,
  varchar,
  timestamp,
  jsonb,
  boolean,
  bigint,
} from "drizzle-orm/pg-core";
const time = (name: string) =>
  timestamp(name, { withTimezone: true }).notNull();
export const programs = pgTable("hrd_programs", {
  id: varchar("id").primaryKey(),
  org: varchar("org").notNull(),
  scenario: varchar("scenario").notNull(),
  title: varchar("title").notNull(),
  beforeFrom: time("before_from"),
  start: time("training_start"),
  end: time("training_end"),
  afterUntil: time("after_until"),
  targets: jsonb("targets").notNull(),
  cost: bigint("cost_krw", { mode: "number" }),
  benefit: bigint("benefit_krw", { mode: "number" }),
  enabled: boolean("enabled").notNull(),
});
export const completions = pgTable("hrd_completions", {
  program: varchar("program").notNull(),
  org: varchar("org").notNull(),
  learner: varchar("learner").notNull(),
  completed: time("completed_at"),
  job: varchar("job").notNull(),
  grade: varchar("grade").notNull(),
  department: varchar("department").notNull(),
});
