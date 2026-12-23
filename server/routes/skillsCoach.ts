import { protectedRoleplay } from "../services/enterprise/roleplayMode";
import { prepareGateway, reserveGateway, dispatchGateway, gatewayReport } from "../services/enterprise/coachGateway";
import { hrOrg } from "../services/enterprise/policy";
import { accessAudit } from "../middleware/accessAudit";
import {
  outcome,
  grounded,
  canSubmit,
  findScene,
  prompt,
  schedule,
  summary,
  verify,
} from "../services/coaching/plan";
import { buildRuntimePersonaProfile } from "../services/runtimeScenario";
import { Router } from "express";
import { randomUUID, createHash } from "node:crypto";
import { asc, isNull, and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../storage/db";
import { storage } from "../storage";
import {
  coachTasks as tasks,
  type ChatMessage,
  coachAttempts as attempts,
  feedbacks as f,
  personaRuns as p,
  scenarioRuns as s,
  scenarios,
  users,
  organizations,
} from "@shared/schema";
import type { CoachVerdict, SkillHistory } from "@shared/skillsCoach";
import { asyncHandler, createHttpError } from "./routerHelpers";
import {
  getAIServiceForFeature,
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
router.use(accessAudit("coach"));
const config = () => process.env.SKILLS_COACH_MAPPINGS;
const enabled=()=>!!config()||process.env.COMPETENCY_STUDIO_ENABLED==="true";
function skillsFor(org:string,row:{scenario:string;binding?:import("../../shared/competency").Binding|null}){
  if(!row.binding)return library(config(),org,row.scenario);
  return row.binding.org===org&&row.binding.scenario===row.scenario?row.binding.skills:[];
}
const hidden = () => createHttpError(404, "Coach unavailable");
const stale = () => createHttpError(409, "Refresh coaching data");
async function scope(owner: string) {
  if (!owner || !enabled()) throw hidden();
  const [user] = await db
    .select({ org: users.organizationId })
    .from(users)
    .innerJoin(organizations, eq(users.organizationId, organizations.id))
    .where(
      and(
        eq(users.id, owner),
        eq(users.isActive, true),
        eq(users.isAnonymized, false),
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
      binding:s.competencyBinding,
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
        protectedRoleplay() ? eq(s.gatewayOrgId, actor.org) : undefined,
        isNull(s.reviewOrgId),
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
  const skills = skillsFor(actor.org,row);
  if (!skills.length) throw hidden();
  const run = await storage.getPersonaRun(id);
  if (!run || run.personaSwitchLog?.length) throw hidden();
  const live: ChatMessage[] = await storage.getChatMessagesByPersonaRun(id);
  if (!matchesSource(row.snapshot, live, usesLedger(run))) throw hidden();
  const observations = observe(skills, row.scores, row.details, row.snapshot);
  if (!observations.length) throw hidden();
  const {binding: _binding,...originalRow}=row;
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        originalRow,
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
router.get("/gateway/usage", asyncHandler(async (req, res) => {
  const actor = await storage.getUser(req.user.id);
  const org = hrOrg(actor, req.query.org);
  if (!org || !actor || actor.role !== req.user.role ||
      !(await storage.getOrganization(org))?.isActive) return res.sendStatus(403);
  res.locals.reviewOrg = org;
  const report = await gatewayReport(org);
  if (!report) return res.sendStatus(404);
  res.json(report);
}));
router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  if (!enabled()) {
    res.status(404).end();
    return;
  }
  next();
});
const plansEnabled = () => process.env.SKILLS_COACH_PLANS_ENABLED === "true";
const tasksFor = (actor: Scope) =>
  and(
    eq(attempts.owner, actor.owner),
    eq(attempts.org, actor.org),
    eq(attempts.status, "done"),
  );
async function taskFor(actor: Scope, id: string) {
  if (!plansEnabled()) throw hidden();
  const [item] = await db
    .select({
      task: tasks,
      rehearsal: attempts.answer,
      hinted: attempts.hinted,
      runId: f.personaRunId,
      revision: attempts.revision,
      key: attempts.key,
    })
    .from(tasks)
    .innerJoin(attempts, eq(tasks.attemptId, attempts.id))
    .innerJoin(f, eq(f.id, attempts.feedbackId))
    .where(and(tasksFor(actor), eq(tasks.id, id)));
  if (!item?.runId) throw hidden();
  const src = await source(actor, item.runId);
  const scene = findScene(item.task.sceneId);
  const skill = src.observations.find((o) => o.key === item.key);
  if (
    !scene ||
    !skill?.scene ||
    scene.name !== (skill.practice??skill.name) ||
    item.revision !== src.revision
  )
    throw hidden();
  return {
    task: item.task,
    scene,
    skill,
    reflection: item.task.kind === "transfer" && item.task.answer && item.task.result
      ? {
          name: skill.name,
          goal: skill.goal,
          cue: skill.scene.cue,
          original: skill.scene.original,
          quote: skill.scene.quote,
          rehearsal: item.rehearsal,
          hinted: item.hinted,
        }
      : undefined,
  };
}
router.get(
  "/tasks",
  asyncHandler(async (req, res) => {
    if (!plansEnabled()) return res.json([]);
    const actor = await scope(req.user.id);
    const rows = await db
      .select({ task: tasks, scenario: s.scenarioId, binding:s.competencyBinding,key: attempts.key })
      .from(tasks)
      .innerJoin(attempts, eq(tasks.attemptId, attempts.id))
      .innerJoin(f, eq(f.id, attempts.feedbackId))
      .innerJoin(p, eq(p.id, f.personaRunId))
      .innerJoin(s, eq(s.id, p.scenarioRunId))
      .innerJoin(scenarios, eq(scenarios.id, s.scenarioId))
      .where(
        and(
          tasksFor(actor),
          eq(s.userId, actor.owner),
        protectedRoleplay() ? eq(s.gatewayOrgId, actor.org) : undefined,
        isNull(s.reviewOrgId),
          eq(scenarios.organizationId, actor.org),
          eq(scenarios.isDeleted, false),
          eq(f.reportStatus, "valid"),
          eq(p.feedbackStatus, "completed"),
        ),
      )
      .orderBy(asc(tasks.dueAt));
    res.json(
      rows
        .filter((r) =>
          skillsFor(actor.org,r).some(
            (k) =>
              k.key === r.key && (k.practice??k.name) === findScene(r.task.sceneId)?.name,
          ),
        )
        .map((r) => summary(r.task, Date.now())),
    );
  }),
);
router.get(
  "/tasks/:id",
  asyncHandler(async (req, res) => {
    const { task, scene, skill, reflection } = await taskFor(
      await scope(req.user.id),
      req.params.id,
    );
    const view = summary(task, Date.now());
    if (view.state === "scheduled") throw hidden();
    const result = outcome(task, Date.now());
    res.json({
      ...view,
      cue: scene.cue,
      hint: task.kind === "review" ? skill.goal : undefined,
      answer: task.answer ?? undefined,
      result: result ? grounded(result, task.answer ?? "", scene.cue) : undefined,
      reflection,
    });
  }),
);
router.post(
  "/tasks/:id",
  checkTokenQuota,
  asyncHandler(async (req, res) => {
    const actor = await scope(req.user.id);
    const body = z
      .object({ answer: z.string().trim().min(1).max(1200) })
      .strict()
      .safeParse(req.body);
    if (!body.success) throw createHttpError(400, "Invalid answer");
    const { answer } = body.data;
    const { task, scene } = await taskFor(actor, req.params.id);
    if (task.result && task.answer === answer) return res.json(grounded(task.result, answer, scene.cue));
    if (!canSubmit(task, answer, Date.now())) throw stale();
    const lease = randomUUID();
    const question = prompt(task.sceneId, answer);
    const job = prepareGateway(actor.org, "evaluation", [{ role: "user", content: question }]);
    const claim = (connection: Pick<typeof db, "update">) => connection
      .update(tasks)
      .set({
        answer,
        submittedAt: task.submittedAt ?? new Date(),
        lease,
        leaseUntil: new Date(Date.now() + 120000),
        calls: task.calls + 1,
      })
      .where(
        and(
          eq(tasks.id, task.id),
          eq(tasks.calls, task.calls),
          isNull(tasks.result),
        ),
      )
      .returning({ id: tasks.id });
    const [claimed] = job ? await db.transaction(async tx => {
      await reserveGateway(tx, job);
      const rows = await claim(tx);
      if (!rows.length) throw stale();
      return rows;
    }) : await claim(db);
    if (!claimed) throw stale();
    const owns = and(eq(tasks.id, task.id), eq(tasks.lease, lease));
    let result: CoachVerdict;
    try {
      const raw = job ? await dispatchGateway(job)
        : await (await getAIServiceForFeature("evaluation")).generateText(question, {
            signal: AbortSignal.timeout(90000),
          });
      result = verify(raw, answer, scene.cue);
    } catch {
      if (task.calls < 2) {
        await db
          .update(tasks)
          .set({ lease: null, leaseUntil: null })
          .where(owns);
        throw createHttpError(503, "Retry saved answer");
      }
      result = {
        status: "uncertain",
        quote: "",
        feedback: "평가 서비스가 응답하지 않아 판정을 보류했습니다.",
      };
    }
    const current = await scope(actor.owner);
    if (current.org !== actor.org) throw hidden();
    await taskFor(current, task.id);
    const [saved] = await db
      .update(tasks)
      .set({ result, lease: null, leaseUntil: null })
      .where(owns)
      .returning({ id: tasks.id });
    if (!saved) throw stale();
    res.json(result);
  }),
);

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
      const skills = skillsFor(actor.org,row);
      for (const o of observe(skills, row.scores, row.details, [])) {
        const key = JSON.stringify([
          row.scenario,
          o.frameworkVersion,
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
    const { prior, job } = await db.transaction(async (tx) => {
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
        return { prior: old, job: null };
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
      const profile = buildRuntimePersonaProfile(persona, null, true);
      const situation = (scenario as RoleplayScenario).context?.situation;
      const job = prepareGateway(actor.org, "replay", [
        { role: "system", content: "직장 대화를 이어가는 상대역이다. 다음 설정에 따라 한국어로 자연스럽게 한 차례만 답하라. 채점이나 해설은 하지 마라. " +
          JSON.stringify({
            role: typeof profile.role === "string" ? profile.role : undefined,
            style: typeof profile.personality === "string" ? profile.personality : undefined,
            situation: typeof situation === "string" ? situation : undefined,
            difficulty: src.run.difficulty,
          }) },
        ...messages.map(m => ({
          role: m.sender === "user" ? "user" as const : "assistant" as const,
          content: m.message,
        })),
      ]);
      if (job) await reserveGateway(tx, job);
      const inserted = await tx
        .insert(attempts)
        .values({ ...actor, ...input, feedbackId, status: "pending" })
        .onConflictDoNothing()
        .returning({ id: attempts.id });
      if (!inserted.length) throw stale();
      return { prior: null, job };
    });
    if (prior) return res.json({ reply: prior.reply });
    try {
      const result = job ? { content: await dispatchGateway(job) } : await generateAIResponse(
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
      const scheduled = await db.transaction(async (tx) => {
        const [saved] = await tx
          .update(attempts)
          .set({ status: "done", reply: result.content })
          .where(and(eq(attempts.id, input.id), eq(attempts.status, "pending")))
          .returning({ id: attempts.id });
        if (!saved) throw stale();
        if (!plansEnabled()) return false;
        const skill = latest.observations.find((o) => o.key === input.key);
        if (!skill || 100 * skill.score >= skill.max * skill.target)
          return false;
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${actor.owner}),hashtext(${actor.org}))`,
        );
        const used = await tx
          .select({
            sceneId: tasks.sceneId,
            key: attempts.key,
            feedbackId: attempts.feedbackId,
            revision: attempts.revision,
          })
          .from(tasks)
          .innerJoin(attempts, eq(tasks.attemptId, attempts.id))
          .where(tasksFor(actor));
        if (
          used.some(
            (t) =>
              t.feedbackId === feedbackId &&
              t.key === input.key &&
              t.revision === input.revision,
          )
        )
          return false;
        const plan = schedule(
          skill.practice??skill.name,
          used.map((t) => t.sceneId),
          src.turns.map((t) => t.message).join("\n"),
          Date.now(),
        );
        if (!plan.length) return false;
        await tx.insert(tasks).values(
          plan.map((item) => ({
            ...item,
            id: randomUUID(),
            attemptId: saved.id,
          })),
        );
        return true;
      });
      res.json({ reply: result.content, scheduled });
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
