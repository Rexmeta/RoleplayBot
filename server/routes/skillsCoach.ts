import { buildRuntimePersonaProfile } from "../services/runtimeScenario";
import { Router } from "express";
import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../storage/db";
import { storage } from "../storage";
import {
  type ChatMessage,
  coachAttempts as attempts,
  feedbacks as f,
  personaRuns as p,
  scenarioRuns as s,
  scenarios,
  users,
  organizations,
} from "@shared/schema";
import type { SkillHistory } from "@shared/skillsCoach";
import { asyncHandler, createHttpError } from "./routerHelpers";
import {
  generateAIResponse,
  type RoleplayScenario,
  type ScenarioPersona,
} from "../services/aiServiceFactory";
import { checkTokenQuota } from "../middleware/tokenQuotaMiddleware";
import {
  usesLedger,
  ledgerRuntimeBinding,
} from "../services/conversationLedger/transcript";
import {
  branch,
  matchesSource,
  library,
  observe,
} from "../services/coaching/policy";

const router = Router();
const config = () => process.env.SKILLS_COACH_MAPPINGS;
const hidden = () => createHttpError(404, "Coach unavailable");
const stale = () => createHttpError(409, "Refresh coaching data");
async function scope(owner: string) {
  if (!owner || !config()) throw hidden();
  const [user] = await db
    .select({ org: users.organizationId })
    .from(users)
    .innerJoin(organizations, eq(users.organizationId, organizations.id))
    .where(
      and(
        eq(users.id, owner),
        eq(users.isActive, true),
        eq(organizations.isActive, true),
      ),
    );
  if (!user?.org) throw hidden();
  return { owner, org: user.org };
}
type Scope = Awaited<ReturnType<typeof scope>>;
function reports(actor: Scope, runId?: string) {
  return db
    .select({
      feedbackId: f.id,
      runId: p.id,
      scenario: s.scenarioId,
      title: s.scenarioName,
      completed: p.completedAt,
      scores: f.scores,
      details: sql<
        NonNullable<typeof f.$inferSelect.detailedFeedback>["scores"]
      >`${f.detailedFeedback}->'scores'`,
      rubric: sql<string>`${f.rubricSnapshot}->>'id'`,
      version: f.criteriaSetVersion,
      snapshot: runId ? f.conversationSnapshot : sql<any[]>`'[]'::jsonb`,
    })
    .from(p)
    .innerJoin(s, eq(p.scenarioRunId, s.id))
    .innerJoin(f, eq(f.personaRunId, p.id))
    .innerJoin(scenarios, eq(scenarios.id, s.scenarioId))
    .where(
      and(
        eq(s.userId, actor.owner),
        eq(scenarios.organizationId, actor.org),
        eq(scenarios.isDeleted, false),
        eq(p.status, "completed"),
        eq(p.mode, "text"),
        eq(p.feedbackStatus, "completed"),
        eq(f.reportStatus, "valid"),
        eq(s.status, "completed"),
        runId ? eq(p.id, runId) : undefined,
      ),
    )
    .orderBy(desc(p.completedAt), desc(f.id))
    .limit(runId ? 1 : 100);
}
async function source(actor: Scope, id: string) {
  const [row] = await reports(actor, id);
  if (!row || !Array.isArray(row.snapshot) || !Array.isArray(row.details))
    throw hidden();
  const skills = library(config(), actor.org, row.scenario);
  if (!skills.length) throw hidden();
  const run = await storage.getPersonaRun(id);
  if (!run || run.personaSwitchLog?.length) throw hidden();
  const live: ChatMessage[] = await storage.getChatMessagesByPersonaRun(id);
  if (!matchesSource(row.snapshot, live, usesLedger(run))) throw hidden();
  const observations = observe(skills, row.scores, row.details, row.snapshot);
  if (!observations.length) throw hidden();
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        row,
        skills,
        live.map((m) => [m.id, (m as any).ledger?.revision]),
      ]),
    )
    .digest("hex");
  const binding = await ledgerRuntimeBinding(row.runId);
  const parent = await storage.getScenarioRun(run.scenarioRunId);
  if (!parent || parent.userId !== actor.owner) throw hidden();
  const scenario = binding?.scenarioSnapshot ?? parent.scenarioSnapshot;
  const persona = binding?.personaSnapshot ?? run.personaSnapshot;
  if (!scenario || !persona) for (const o of observations) delete o.scene;
  return {
    row,
    observations,
    revision,
    run,
    turns: row.snapshot,
    scenario,
    persona,
  };
}
router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  if (!config()) {
    res.status(404).end();
    return;
  }
  next();
});
router.get(
  "/me",
  asyncHandler(async (req, res) => {
    const actor = await scope(req.user.id);
    const profiles = new Map<string, SkillHistory>();
    const seen = new Set<string>();
    for (const row of await reports(actor)) {
      if (seen.has(row.runId) || !Array.isArray(row.details) || !row.completed)
        continue;
      seen.add(row.runId);
      const skills = library(config(), actor.org, row.scenario);
      for (const o of observe(skills, row.scores, row.details, [])) {
        const key = JSON.stringify([
          row.scenario,
          row.rubric,
          row.version,
          o.key,
          o.max,
        ]);
        const profile: SkillHistory = profiles.get(key) ?? {
          title: row.title,
          version: row.version,
          ...skills.find((k) => k.key === o.key)!,
          observations: [],
        };
        profile.observations.push({
          runId: row.runId,
          date: row.completed.toISOString(),
          score: o.score,
          max: o.max,
        });
        profiles.set(key, profile);
      }
    }
    res.json(Array.from(profiles.values()));
  }),
);
router.get(
  "/runs/:id",
  asyncHandler(async (req, res) => {
    const actor = await scope(req.user.id);
    const src = await source(actor, req.params.id);
    const history = await db
      .select({
        key: attempts.key,
        answer: attempts.answer,
        reply: attempts.reply,
        hinted: attempts.hinted,
      })
      .from(attempts)
      .where(
        and(
          eq(attempts.feedbackId, src.row.feedbackId),
          eq(attempts.revision, src.revision),
          eq(attempts.owner, actor.owner),
          eq(attempts.org, actor.org),
          eq(attempts.status, "done"),
        ),
      )
      .orderBy(desc(attempts.createdAt))
      .limit(10);
    res.json({ skills: src.observations, revision: src.revision, history });
  }),
);
const request = z
  .object({
    id: z.string().uuid(),
    key: z.string().min(1).max(128),
    revision: z.string().length(64),
    answer: z.string().trim().min(1).max(1200),
    hinted: z.boolean(),
  })
  .strict();
router.post(
  "/runs/:id/replay",
  checkTokenQuota,
  asyncHandler(async (req, res) => {
    const actor = await scope(req.user.id);
    const parsed = request.safeParse(req.body);
    if (!parsed.success) throw createHttpError(400, "Invalid replay");
    const input = parsed.data;
    const src = await source(actor, req.params.id);
    const scene = src.observations.find((o) => o.key === input.key)?.scene;
    if (!scene || input.revision !== src.revision) throw stale();
    const { scenario, persona } = src;
    if (!scenario || !persona) throw hidden();
    const messages = branch(src.turns, scene.index, input.answer);
    const feedbackId = src.row.feedbackId;
    const prior = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${feedbackId}))`,
      );
      const records = await tx
        .select()
        .from(attempts)
        .where(
          and(
            eq(attempts.feedbackId, feedbackId),
            eq(attempts.owner, actor.owner),
            eq(attempts.org, actor.org),
          ),
        );
      const old = records.find((r) => r.id === input.id);
      if (old) {
        if (
          old.revision !== input.revision ||
          old.key !== input.key ||
          old.answer !== input.answer ||
          old.status !== "done"
        )
          throw stale();
        return old;
      }
      if (records.length >= 10)
        throw createHttpError(429, "Replay limit reached");
      if (
        records.some(
          (r) =>
            r.status === "pending" &&
            Date.now() - r.createdAt.getTime() < 180000,
        )
      )
        throw stale();
      const inserted = await tx
        .insert(attempts)
        .values({ ...actor, ...input, feedbackId, status: "pending" })
        .onConflictDoNothing()
        .returning({ id: attempts.id });
      if (!inserted.length) throw stale();
      return null;
    });
    if (prior) return res.json({ reply: prior.reply });
    try {
      const result = await generateAIResponse(
        { ...scenario, difficulty: src.run.difficulty } as RoleplayScenario,
        messages,
        buildRuntimePersonaProfile(persona, null, true) as ScenarioPersona,
        undefined,
        "ko",
      );
      if (!result.content?.trim()) throw createHttpError(502, "Empty replay");
      const current = await scope(actor.owner);
      if (current.org !== actor.org) throw hidden();
      const latest = await source(current, src.row.runId);
      if (
        !latest.scenario ||
        !latest.persona ||
        latest.revision !== src.revision
      )
        throw stale();
      const saved = await db
        .update(attempts)
        .set({ status: "done", reply: result.content })
        .where(eq(attempts.id, input.id))
        .returning({ id: attempts.id });
      if (!saved.length) throw stale();
      res.json({ reply: result.content });
    } catch (error) {
      await db
        .update(attempts)
        .set({ status: "failed" })
        .where(and(eq(attempts.id, input.id), eq(attempts.status, "pending")));
      throw error;
    }
  }),
);
export default router;
