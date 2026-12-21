import { and, eq, isNull, gt, lte, inArray, notInArray, sql } from "drizzle-orm";
import {
  assessmentReviewers as grants,
  users,
  organizations,
  scenarios,
  scenarioRuns as runs,
  personaRuns as personas,
  feedbacks as reports,
} from "@shared/schema";
import { db } from "../../storage/db";
import { storage } from "../../storage";
import { staffOrg, privateScenarios } from "./policy";

// Shared predicate for individual reads, HR dashboards and exports.
function scope(org: string, reviewer: string, category?: string | null) {
  const hidden = privateScenarios(org);
  return and(
    eq(runs.reviewOrgId, org),
    eq(grants.reviewer, reviewer),
    eq(grants.org, org),
    eq(grants.scenario, runs.scenarioId),
    isNull(grants.revokedAt),
    lte(grants.startsAt, sql`now()`),
    gt(grants.expiresAt, sql`now()`),
    sql`${runs.startedAt} AT TIME ZONE 'UTC' >= ${grants.startsAt}`,
    eq(users.organizationId, org),
    eq(users.isActive, true),
    eq(users.isAnonymized, false),
    eq(organizations.isActive, true),
    eq(scenarios.organizationId, org),
    eq(scenarios.isDeleted, false),
    eq(runs.status, "completed"),
    eq(personas.status, "completed"),
    category ? eq(scenarios.categoryId, category) : undefined,
    !hidden
      ? sql`false`
      : hidden.length
        ? notInArray(runs.scenarioId, hidden)
        : undefined,
  );
}

export async function mayReview(
  reviewer: string,
  runId: string,
  owner: string,
) {
  if (!reviewer || !owner || !runId) return false;
  const actor = await storage.getUser(reviewer);
  const org = staffOrg(actor);
  if (!actor || !org) return false;
  const rows = await db
    .select({ id: personas.id })
    .from(personas)
    .innerJoin(runs, eq(runs.id, personas.scenarioRunId))
    .innerJoin(users, eq(users.id, runs.userId))
    .innerJoin(organizations, eq(organizations.id, users.organizationId))
    .innerJoin(scenarios, eq(scenarios.id, runs.scenarioId))
    .innerJoin(grants, eq(grants.scenario, scenarios.id))
    .where(
      and(
        eq(personas.id, runId),
        eq(runs.userId, owner),
        scope(org, reviewer, actor.assignedCategoryId),
      ),
    )
    .limit(1);
  return rows.length === 1;
}

export async function scopedReports(
  org: string,
  reviewer: string,
  member?: string,
) {
  const rows = await db
    .select({
      owner: users.id,
      personaRunId: reports.personaRunId,
      scores: reports.scores,
      overallScore: reports.overallScore,
      createdAt: reports.createdAt,
      reportStatus: reports.reportStatus,
      detailedFeedback: sql<Record<string, unknown>>`jsonb_build_object(
      'reportStatus',${reports.detailedFeedback}->'reportStatus',
      'scenarioName',${reports.detailedFeedback}->'scenarioName',
      'scenarioCategoryName',${reports.detailedFeedback}->'scenarioCategoryName',
      'strengths',${reports.detailedFeedback}->'strengths',
      'improvements',${reports.detailedFeedback}->'improvements')`,
    })
    .from(reports)
    .innerJoin(personas, eq(personas.id, reports.personaRunId))
    .innerJoin(runs, eq(runs.id, personas.scenarioRunId))
    .innerJoin(users, eq(users.id, runs.userId))
    .innerJoin(organizations, eq(organizations.id, users.organizationId))
    .innerJoin(scenarios, eq(scenarios.id, runs.scenarioId))
    .innerJoin(grants, eq(grants.scenario, scenarios.id))
    .where(
      and(
        scope(org, reviewer),
        member ? eq(users.id, member) : undefined,
        eq(reports.reportStatus, "valid"),
        eq(personas.feedbackStatus, "completed"),
      ),
    );
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = groups.get(row.owner) ?? [];
    group.push(row);
    groups.set(row.owner, group);
  }
  return groups;
}

// Only fields needed by participant screens. Do not select prompts or job payloads.
export async function reviewerRows(id: string, member?: string) {
  const actor = await storage.getUser(id);
  const org = staffOrg(actor);
  if (!actor || !org)
    throw Object.assign(Error("Reviewer scope required"), { status: 403 });
  const base = db
    .select({
      member: {
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        tier: users.tier,
      },
      run: {
        id: runs.id,
        userId: runs.userId,
        scenarioId: runs.scenarioId,
        scenarioName: runs.scenarioName,
        scenarioVersionId: runs.scenarioVersionId,
        startedAt: runs.startedAt,
        completedAt: runs.completedAt,
        status: runs.status,
        difficulty: runs.difficulty,
        mode: runs.mode,
        attemptNumber: runs.attemptNumber,
        totalScore: runs.totalScore,
      },
      persona: {
        id: personas.id,
        scenarioRunId: personas.scenarioRunId,
        personaName: personas.personaName,
        personaId: personas.personaId,
        status: personas.status,
        startedAt: personas.startedAt,
        completedAt: personas.completedAt,
        score: personas.score,
        turnCount: personas.turnCount,
        mode: personas.mode,
      },
      report: {
        id: reports.id,
        personaRunId: reports.personaRunId,
        overallScore: reports.overallScore,
        criteriaSetVersion: reports.criteriaSetVersion,
        scores: reports.scores,
        reportStatus: reports.reportStatus,
        createdAt: reports.createdAt,
      },
    })
    .from(personas)
    .innerJoin(runs, eq(runs.id, personas.scenarioRunId))
    .innerJoin(users, eq(users.id, runs.userId))
    .innerJoin(organizations, eq(organizations.id, users.organizationId))
    .innerJoin(scenarios, eq(scenarios.id, runs.scenarioId))
    .innerJoin(grants, eq(grants.scenario, scenarios.id))
    .leftJoin(
      reports,
      and(
        eq(reports.personaRunId, personas.id),
        eq(reports.reportStatus, "valid"),
        eq(personas.feedbackStatus, "completed"),
      ),
    )
    .where(
      and(
        scope(org, id, actor.assignedCategoryId),
        member ? eq(users.id, member) : undefined,
      ),
    );
  const rows = await base;
  return {
    allUsers: Array.from(
      new Map(rows.map((r) => [r.member.id, r.member])).values(),
    ),
    allScenarioRuns: Array.from(
      new Map(rows.map((r) => [r.run.id, r.run])).values(),
    ),
    allPersonaRuns: Array.from(
      new Map(rows.map((r) => [r.persona.id, r.persona])).values(),
    ),
    allFeedbacks: rows.flatMap((r) => (r.report ? [r.report] : [])),
  };
}

// Reuse the live scenario assignment and privacy exclusions on every read.
export function calibrationSources(org:string, reviewer:string, category:string|null, id?:string) {
  return db.select({
    id: reports.id, run: personas.id, scenario:runs.scenarioId,title:runs.scenarioName,
    version:runs.scenarioVersionId, rubric:reports.rubricSnapshot, model:reports.modelSnapshot,
    prompt:reports.evaluationPromptSnapshot, turns:reports.conversationSnapshot, scores:reports.scores,
    details:sql<unknown>`${reports.detailedFeedback}->'scores'`,
  }).from(reports)
    .innerJoin(personas,eq(personas.id,reports.personaRunId))
    .innerJoin(runs,eq(runs.id,personas.scenarioRunId))
    .innerJoin(users,eq(users.id,runs.userId))
    .innerJoin(organizations,eq(organizations.id,users.organizationId))
    .innerJoin(scenarios,eq(scenarios.id,runs.scenarioId))
    .innerJoin(grants,eq(grants.scenario,scenarios.id))
    .where(and(scope(org,reviewer,category),eq(runs.gatewayOrgId,org),isNull(runs.competencyBinding),
      sql`${runs.userId} <> ${reviewer}`,eq(reports.reportStatus,"valid"),eq(personas.feedbackStatus,"completed"),
      id ? eq(reports.id,id):undefined))
    .orderBy(sql`${reports.createdAt} desc`,reports.id).limit(id?1:100);
}

// The HR view cannot read transcripts, private practice, calibration notes or personal plans.
export async function impactSource(
  org: string,
  reviewer: string,
  selected?: string,
) {
  const assessment = and(
    scope(org, reviewer),
    eq(runs.gatewayOrgId, org),
    isNull(runs.competencyBinding),
    eq(reports.reportStatus, "valid"),
    eq(personas.feedbackStatus, "completed"),
    sql`${reports.modelSnapshot}->>'provider' = 'enterprise-gateway'`,
    sql`${reports.modelSnapshot}->>'language' = ${personas.language}`,
    sql`${reports.rubricSnapshot}->>'version' = ${reports.criteriaSetVersion}::text`,
  );
  const fields = {
    id: reports.id,
    owner: users.id,
    at: personas.completedAt,
    started: personas.startedAt,
    scenarioVersion: runs.scenarioVersionId,
    persona: personas.personaId,
    difficulty: personas.difficulty,
    mode: personas.mode,
    language: personas.language,
    model: sql<string | null>`${reports.modelSnapshot}->>'model'`,
    rubric: sql<string | null>`${reports.rubricSnapshot}->>'id'`,
    version: reports.criteriaSetVersion,
    scores: reports.scores,
  };
  const { lmsConfig, lmsImpact } = await import("./lmsImpact");
  const external = lmsConfig(org);
  if (external) {
    if (!external.mappings.length)
      return { source: "lms", choices: [], report: null };
    const allowed = await db
      .selectDistinct({ scenario: runs.scenarioId })
      .from(runs)
      .innerJoin(personas, eq(personas.scenarioRunId, runs.id))
      .innerJoin(reports, eq(reports.personaRunId, personas.id))
      .innerJoin(users, eq(users.id, runs.userId))
      .innerJoin(organizations, eq(organizations.id, users.organizationId))
      .innerJoin(scenarios, eq(scenarios.id, runs.scenarioId))
      .innerJoin(grants, eq(grants.scenario, scenarios.id))
      .where(
        and(
          assessment,
          inArray(
            scenarios.id,
            external.mappings.map((m) => m.scenario),
          ),
        ),
      );
    return lmsImpact(
      external,
      new Set(allowed.map((r) => r.scenario)),
      selected,
      async (scenario, tenant, program) => {
        const rows = await db
          .select({
            ...fields,
            objectId: sql<string>`directory.object_id::text`,
          })
          .from(runs)
          .innerJoin(personas, eq(personas.scenarioRunId, runs.id))
          .innerJoin(reports, eq(reports.personaRunId, personas.id))
          .innerJoin(users, eq(users.id, runs.userId))
          .innerJoin(organizations, eq(organizations.id, users.organizationId))
          .innerJoin(scenarios, eq(scenarios.id, runs.scenarioId))
          .innerJoin(grants, eq(grants.scenario, scenarios.id))
          .innerJoin(
            sql`enterprise_identities as directory`,
            sql`directory.user_id = ${users.id} and directory.enabled and directory.org_id = ${org} and directory.tenant_id = ${tenant}::uuid`,
          )
          .where(
            and(
              assessment,
              eq(scenarios.id, scenario),
              sql`${personas.startedAt} >= ${program.beforeFrom.toISOString()}::timestamptz at time zone 'UTC' and ${personas.completedAt} < ${program.afterUntil.toISOString()}::timestamptz at time zone 'UTC'`,
            ),
          );
        return rows.flatMap((r) => (r.at ? [{ ...r, at: r.at }] : []));
      },
    );
  }
  const { programs: q, completions: t } = await import("./impactTables");
  const { impact } = await import("./impact");
  const eligible = and(
    assessment,
    eq(q.org, org),
    eq(q.enabled, true),
    eq(t.org, org),
    sql`${t.completed} >= ${q.start} and ${t.completed} < ${q.end}`,
    sql`${personas.startedAt} at time zone 'UTC' >= ${q.beforeFrom} and ${personas.completedAt} at time zone 'UTC' < ${q.afterUntil}`,
  );
  const joined = db
    .selectDistinct({ id: q.id, title: q.title, start: q.start })
    .from(q)
    .innerJoin(runs, eq(runs.scenarioId, q.scenario))
    .innerJoin(t, and(eq(t.program, q.id), eq(t.learner, runs.userId)))
    .innerJoin(personas, eq(personas.scenarioRunId, runs.id))
    .innerJoin(reports, eq(reports.personaRunId, personas.id))
    .innerJoin(users, eq(users.id, runs.userId))
    .innerJoin(organizations, eq(organizations.id, users.organizationId))
    .innerJoin(scenarios, eq(scenarios.id, runs.scenarioId))
    .innerJoin(grants, eq(grants.scenario, scenarios.id))
    .where(eligible)
    .orderBy(sql`${q.start} desc`, q.id);
  const choices = await joined;
  const id = selected ?? choices[0]?.id;
  if (!id || !choices.some((c) => c.id === id))
    return { choices, report: null };
  const [program] = await db
    .select()
    .from(q)
    .where(and(eq(q.id, id), eq(q.org, org), eq(q.enabled, true)));
  if (!program) return { choices, report: null };
  const rows = await db
    .select({
      ...fields,
      department: t.department,
      grade: t.grade,
      job: t.job,
    })
    .from(q)
    .innerJoin(runs, eq(runs.scenarioId, q.scenario))
    .innerJoin(t, and(eq(t.program, q.id), eq(t.learner, runs.userId)))
    .innerJoin(personas, eq(personas.scenarioRunId, runs.id))
    .innerJoin(reports, eq(reports.personaRunId, personas.id))
    .innerJoin(users, eq(users.id, runs.userId))
    .innerJoin(organizations, eq(organizations.id, users.organizationId))
    .innerJoin(scenarios, eq(scenarios.id, runs.scenarioId))
    .innerJoin(grants, eq(grants.scenario, scenarios.id))
    .where(and(eligible, eq(q.id, id)));
  return {
    choices,
    report: impact(
      program,
      rows.flatMap((r) => (r.at ? [{ ...r, at: r.at }] : [])),
    ),
  };
}
