import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "../../storage/db";
import { storage } from "../../storage";
import { lmsLaunches, type LmsLaunch, type LmsProtocol } from "@shared/schema";
import { generatePlayToken, hashPassword } from "../../auth";
import { fileManager } from "../fileManager";
import { captureOrganizationRunSnapshot } from "../scenarios/organizationOverride";
import { sendLtiAgsScore } from "./lmsAgs";

const LMS_EMAIL_DOMAIN = "lms.invalid";
const LAUNCH_PREFIX = "lml_";
const ACCESS_PREFIX = "lma_";
const LMS_ACCESS_TTL_MS = 2 * 60 * 60 * 1000;

export function hashLmsToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function newLmsToken(prefix: string): string {
  return prefix + randomBytes(32).toString("base64url");
}

/**
 * Normalize RoleplayX AI overallScore (typically 0..5 or 0..100) to an integer 0..100 scale.
 */
export function normalizeScoreTo100(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const scaled = n <= 5 ? n * 20 : n;
  return Math.max(0, Math.min(100, Math.round(scaled)));
}

export interface CreateLmsLaunchInput {
  protocol: LmsProtocol;
  platformId?: string | null;
  scormPackageId?: string | null;
  scenarioId: string;
  personaId?: string | null;
  organizationId?: string | null;
  language?: string;
  difficulty?: number;
  passingScore?: number;
  allowedOrigins?: string[];
  lmsUserId?: string | null;
  lmsUserName?: string | null;
  lmsUserEmail?: string | null;
  lmsContextId?: string | null;
  lmsResourceLinkId?: string | null;
  agsLineItemUrl?: string | null;
  agsScopes?: string[];
}

export async function createLmsRoleplayLaunch(input: CreateLmsLaunchInput) {
  const scenarios = await fileManager.getAllScenarios();
  const scenario = scenarios.find((s: any) => s.id === input.scenarioId);
  if (!scenario) {
    throw new Error(`Scenario not found: ${input.scenarioId}`);
  }

  const personas = Array.isArray(scenario.personas) ? scenario.personas : [];
  const actor =
    (input.personaId ? personas.find((p: any) => p.id === input.personaId) : null) ??
    personas.find((p: any) => p.isPrimary) ??
    personas[0];

  if (!actor) {
    throw new Error(`Scenario "${scenario.id}" has no configured persona`);
  }

  const language = (input.language || "ko").trim() || "ko";
  const difficulty = Math.max(1, Math.min(4, Number(input.difficulty ?? scenario.difficulty ?? 2) || 2));
  const passingScore = Math.max(0, Math.min(100, Number(input.passingScore ?? 70) || 70));

  const learnerName = (input.lmsUserName || "").trim() || "LMS Learner";
  const user = await storage.createUser({
    email: `lms-${randomUUID()}@${LMS_EMAIL_DOMAIN}`,
    password: await hashPassword(randomBytes(32).toString("base64url")),
    name: learnerName,
    preferredLanguage: language,
  } as any);

  const binding = await captureOrganizationRunSnapshot(scenario.id, input.organizationId ?? null, language);
  const scenarioRun = await storage.createScenarioRun({
    userId: user.id,
    scenarioId: scenario.id,
    scenarioName: scenario.title || scenario.id,
    ...binding,
    attemptNumber: 1,
    mode: "text",
    difficulty,
    status: "active",
  } as any);

  const personaRun = await storage.createPersonaRun({
    scenarioRunId: scenarioRun.id,
    personaId: actor.id,
    language,
    personaName: actor.name,
    personaSnapshot: {},
    mbtiType: actor.mbti ?? actor.personaRef?.replace(/\.json$/i, "") ?? null,
    phase: 1,
    mode: "text",
    difficulty,
    status: "active",
  } as any);

  const launchToken = newLmsToken(LAUNCH_PREFIX);
  const accessExpiresAt = new Date(Date.now() + LMS_ACCESS_TTL_MS);
  const passbackStatus =
    input.protocol === "lti13" && input.agsLineItemUrl ? "pending" : "not_applicable";

  const [launch] = await db
    .insert(lmsLaunches)
    .values({
      protocol: input.protocol,
      platformId: input.platformId ?? null,
      scormPackageId: input.scormPackageId ?? null,
      scenarioId: scenario.id,
      personaId: actor.id,
      scenarioRunId: scenarioRun.id,
      personaRunId: personaRun.id,
      userId: user.id,
      launchTokenHash: hashLmsToken(launchToken),
      accessExpiresAt,
      lmsUserId: input.lmsUserId ?? null,
      lmsUserName: learnerName,
      lmsUserEmail: input.lmsUserEmail ?? null,
      lmsContextId: input.lmsContextId ?? null,
      lmsResourceLinkId: input.lmsResourceLinkId ?? null,
      agsLineItemUrl: input.agsLineItemUrl ?? null,
      agsScopes: input.agsScopes ?? [],
      language,
      passingScore,
      allowedOrigins: input.allowedOrigins ?? [],
      status: "active",
      passbackStatus,
    })
    .returning();

  return {
    launch,
    launchToken,
    playPath: `/lms-play/${launchToken}`,
    personaName: actor.name as string,
    scenarioTitle: (scenario.title || scenario.id) as string,
  };
}

export async function peekLmsLaunchToken(token: string): Promise<LmsLaunch | null> {
  if (!token.startsWith(LAUNCH_PREFIX)) return null;
  const [row] = await db
    .select()
    .from(lmsLaunches)
    .where(eq(lmsLaunches.launchTokenHash, hashLmsToken(token)))
    .limit(1);
  if (!row || row.launchTokenRedeemedAt || new Date(row.accessExpiresAt) <= new Date()) {
    return null;
  }
  return row;
}

export async function redeemLmsLaunchToken(token: string) {
  if (!token.startsWith(LAUNCH_PREFIX)) return null;
  const now = new Date();
  const accessToken = newLmsToken(ACCESS_PREFIX);

  const [updated] = await db
    .update(lmsLaunches)
    .set({
      launchTokenRedeemedAt: now,
      accessTokenHash: hashLmsToken(accessToken),
    })
    .where(
      and(
        eq(lmsLaunches.launchTokenHash, hashLmsToken(token)),
        isNull(lmsLaunches.launchTokenRedeemedAt),
        gt(lmsLaunches.accessExpiresAt, now),
      ),
    )
    .returning();

  if (!updated) return null;

  const ttlSeconds = Math.max(60, Math.floor((new Date(updated.accessExpiresAt).getTime() - now.getTime()) / 1000));
  const appToken = generatePlayToken(
    updated.userId,
    {
      playRunId: updated.personaRunId,
      playScenarioId: updated.scenarioId,
      playSessionId: updated.id,
    },
    ttlSeconds,
  );

  return {
    launch: updated,
    accessToken,
    appToken,
  };
}

export async function resolveLmsAccessToken(accessToken: string): Promise<LmsLaunch | null> {
  if (!accessToken.startsWith(ACCESS_PREFIX)) return null;
  const [row] = await db
    .select()
    .from(lmsLaunches)
    .where(eq(lmsLaunches.accessTokenHash, hashLmsToken(accessToken)))
    .limit(1);
  if (!row || new Date(row.accessExpiresAt) <= new Date()) return null;
  return row;
}

/**
 * Called automatically when durable AI feedback completes for a personaRunId.
 * Records the normalized AI score (0..100), pass/fail status, and triggers
 * real-time LTI 1.3 AGS grade passback when applicable.
 */
export async function recordLmsFeedbackAndPassback(
  personaRunId: string,
  report: { overallScore?: number; summary?: string } | null | undefined,
): Promise<void> {
  const [launch] = await db
    .select()
    .from(lmsLaunches)
    .where(eq(lmsLaunches.personaRunId, personaRunId))
    .limit(1);

  if (!launch) return;

  const scoreRaw = normalizeScoreTo100(report?.overallScore ?? 0);
  const passed = scoreRaw >= (launch.passingScore ?? 70);
  const summary = typeof report?.summary === "string" ? report.summary.trim() : null;

  await db
    .update(lmsLaunches)
    .set({
      status: "completed",
      scoreRaw,
      scoreMax: 100,
      passed,
      feedbackSummary: summary,
      completedAt: new Date(),
    })
    .where(eq(lmsLaunches.id, launch.id));

  if (launch.protocol === "lti13" && launch.agsLineItemUrl) {
    await sendLtiAgsScore(launch.id);
  }
}
