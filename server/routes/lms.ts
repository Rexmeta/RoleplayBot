import { Router, type Request, type Response, type NextFunction } from "express";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../storage/db";
import { storage } from "../storage";
import {
  lmsLtiPlatforms,
  lmsScormPackages,
  lmsLaunches,
  personaRuns,
  feedbacks,
  SCORM_VERSIONS,
} from "@shared/schema";
import { isAuthenticated } from "../auth";
import { fileManager } from "../services/fileManager";
import { sanitizeOrigins } from "../services/agentPlayLink";
import { enqueueFeedbackJob } from "../services/feedbackGenerationService";
import {
  createOidcLoginRedirect,
  getPublicJwks,
  verifyLtiLaunchToken,
} from "../services/lms/ltiCore";
import {
  createLmsRoleplayLaunch,
  peekLmsLaunchToken,
  redeemLmsLaunchToken,
  resolveLmsAccessToken,
  recordLmsFeedbackAndPassback,
} from "../services/lms/lmsLaunchSession";
import { sendLtiAgsScore } from "../services/lms/lmsAgs";
import { buildScormZipBuffer } from "../services/lms/scormPackageBuilder";
import { renderPlayErrorPage } from "../views/agentPlayPage";

function resolvePublicBaseUrl(req: Request): string {
  const configured = (process.env.AGENT_API_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const proto = (req.headers["x-forwarded-proto"] as string)?.split(",")[0]?.trim() || req.protocol || "https";
  const host = (req.headers["x-forwarded-host"] as string)?.split(",")[0]?.trim() || req.get("host") || "";
  return `${proto}://${host}`.replace(/\/+$/, "");
}

function safeCompareSecret(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function requireAdminOrOperator(req: any, res: Response, next: NextFunction) {
  if (req.user?.role !== "admin" && req.user?.role !== "operator") {
    return res.status(403).json({ error: "관리자 또는 운영자 권한이 필요합니다." });
  }
  next();
}

// ── 1. Embedded LMS Player Page Router (/lms-play/:token) ────────────────────
export const lmsPlayPageRouter = Router();

lmsPlayPageRouter.get("/:token", async (req, res, next) => {
  let launch = null;
  try {
    launch = await peekLmsLaunchToken(req.params.token);
  } catch (err) {
    console.error("[LMS] page lookup failed:", err);
  }

  if (!launch) {
    const nonce = randomBytes(16).toString("base64");
    res.setHeader("Content-Security-Policy", `default-src 'none'; style-src 'nonce-${nonce}'; frame-ancestors 'none'`);
    res.setHeader("Cache-Control", "no-store");
    res.status(410).type("html").send(renderPlayErrorPage(nonce));
    return;
  }

  const origins = sanitizeOrigins(launch.allowedOrigins);
  // If explicit origins are configured, restrict frame-ancestors to them; otherwise allow LMS iframes.
  const frameAncestors = origins.length > 0 ? origins.join(" ") : "*";
  res.setHeader("Content-Security-Policy", `frame-ancestors ${frameAncestors}`);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

// ── 2. Public LTI 1.3 & SCORM Protocol + Player API (/api/lms) ───────────────
export const lmsPublicRouter = Router();

// LTI 1.3 JWKS endpoint
lmsPublicRouter.get("/lti/jwks", async (_req, res) => {
  try {
    const jwks = await getPublicJwks();
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json(jwks);
  } catch (err) {
    console.error("[LMS LTI] JWKS error:", err);
    res.status(500).json({ error: "Failed to serve JWKS" });
  }
});

// LTI 1.3 OIDC Third-Party Initiated Login (GET and POST per IMS LTI 1.3 spec)
async function handleOidcLogin(req: Request, res: Response) {
  const params = req.method === "POST" ? { ...req.query, ...req.body } : req.query;
  const iss = String(params.iss || "").trim();
  const loginHint = String(params.login_hint || "").trim();
  const targetLinkUri = params.target_link_uri ? String(params.target_link_uri).trim() : undefined;
  const ltiMessageHint = params.lti_message_hint ? String(params.lti_message_hint).trim() : undefined;
  const clientId = params.client_id ? String(params.client_id).trim() : undefined;

  if (!iss || !loginHint) {
    return res.status(400).json({ error: "Missing required OIDC parameters: iss, login_hint" });
  }

  try {
    const baseUrl = resolvePublicBaseUrl(req);
    const launchUrl = `${baseUrl}/api/lms/lti/launch`;
    const { redirectUrl } = await createOidcLoginRedirect(
      {
        iss,
        login_hint: loginHint,
        target_link_uri: targetLinkUri,
        lti_message_hint: ltiMessageHint,
        client_id: clientId,
      },
      launchUrl,
    );
    res.redirect(302, redirectUrl);
  } catch (err: any) {
    console.error("[LMS LTI] OIDC login error:", err?.message || err);
    res.status(400).json({ error: err?.message || "LTI OIDC login failed" });
  }
}

lmsPublicRouter.get("/lti/login", handleOidcLogin);
lmsPublicRouter.post("/lti/login", handleOidcLogin);

// LTI 1.3 Launch (form_post id_token + state)
lmsPublicRouter.post("/lti/launch", async (req, res) => {
  const idToken = String(req.body?.id_token || "").trim();
  const state = String(req.body?.state || "").trim();

  if (!idToken || !state) {
    return res.status(400).json({ error: "Missing required LTI launch parameters: id_token, state" });
  }

  try {
    const verified = await verifyLtiLaunchToken(idToken, state);
    const scenarioId =
      verified.custom.scenario_id ||
      verified.custom.scenarioId ||
      verified.platform.defaultScenarioId ||
      "";
    const personaId =
      verified.custom.persona_id ||
      verified.custom.personaId ||
      verified.platform.defaultPersonaId ||
      null;
    const language = verified.custom.language || "ko";
    const difficulty = verified.custom.difficulty ? Number(verified.custom.difficulty) : undefined;
    const passingScore = verified.custom.passing_score
      ? Number(verified.custom.passing_score)
      : verified.platform.passingScore;

    if (!scenarioId) {
      return res.status(400).json({
        error: "No scenario configured for this LTI launch. Set a default scenario on the platform or pass custom parameter scenario_id.",
      });
    }

    const created = await createLmsRoleplayLaunch({
      protocol: "lti13",
      platformId: verified.platform.id,
      scenarioId,
      personaId,
      organizationId: verified.platform.organizationId ?? null,
      language,
      difficulty,
      passingScore,
      allowedOrigins: verified.platform.allowedOrigins ?? [],
      lmsUserId: verified.lmsUserId,
      lmsUserName: verified.lmsUserName,
      lmsUserEmail: verified.lmsUserEmail,
      lmsContextId: verified.lmsContextId,
      lmsResourceLinkId: verified.lmsResourceLinkId,
      agsLineItemUrl: verified.agsLineItemUrl,
      agsScopes: verified.agsScopes,
    });

    res.redirect(302, created.playPath);
  } catch (err: any) {
    console.error("[LMS LTI] Launch verification failed:", err?.message || err);
    res.status(401).json({ error: err?.message || "LTI launch verification failed" });
  }
});

// SCORM 1.2 / 2004 Launch (called cross-origin from the SCORM ZIP runtime bridge inside any LMS)
function applyScormCors(req: Request, res: Response) {
  const origin = req.headers.origin;
  res.setHeader("Access-Control-Allow-Origin", origin || "*");
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

lmsPublicRouter.options("/scorm/launch", (req, res) => {
  applyScormCors(req, res);
  res.status(204).end();
});

lmsPublicRouter.post("/scorm/launch", async (req, res) => {
  applyScormCors(req, res);
  const parsed = z
    .object({
      packageId: z.string().min(1).max(128),
      launchSecret: z.string().min(16).max(256),
      learnerId: z.string().max(255).optional(),
      learnerName: z.string().max(255).optional(),
      origin: z.string().max(255).optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid SCORM launch request" });
  }

  try {
    const [pkg] = await db
      .select()
      .from(lmsScormPackages)
      .where(eq(lmsScormPackages.id, parsed.data.packageId))
      .limit(1);

    if (!pkg || !pkg.isActive || !safeCompareSecret(pkg.launchSecret, parsed.data.launchSecret)) {
      return res.status(401).json({ error: "Invalid or inactive SCORM package credentials" });
    }

    const configuredOrigins = sanitizeOrigins(pkg.allowedOrigins);
    const reqOrigin = req.headers.origin || parsed.data.origin || "";
    if (configuredOrigins.length > 0 && reqOrigin && !configuredOrigins.includes(reqOrigin)) {
      return res.status(403).json({ error: "LMS origin not allowed for this SCORM package" });
    }

    const protocol = pkg.scormVersion === "1.2" ? "scorm12" : "scorm2004";
    const created = await createLmsRoleplayLaunch({
      protocol,
      scormPackageId: pkg.id,
      scenarioId: pkg.scenarioId,
      personaId: pkg.personaId,
      organizationId: pkg.organizationId ?? null,
      language: pkg.language,
      difficulty: pkg.difficulty,
      passingScore: pkg.passingScore,
      allowedOrigins: configuredOrigins,
      lmsUserId: parsed.data.learnerId || null,
      lmsUserName: parsed.data.learnerName || null,
    });

    const baseUrl = resolvePublicBaseUrl(req);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      launchId: created.launch.id,
      protocol,
      playUrl: `${baseUrl}${created.playPath}`,
      passingScore: pkg.passingScore,
    });
  } catch (err: any) {
    console.error("[LMS SCORM] Launch failed:", err?.message || err);
    res.status(500).json({ error: err?.message || "Failed to create SCORM launch" });
  }
});

// Embedded LMS Player API: redeem single-use launch token
lmsPublicRouter.post("/play/redeem", async (req, res) => {
  const parsed = z.object({ token: z.string().min(10).max(200) }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid launch token" });
  }

  try {
    const redeemed = await redeemLmsLaunchToken(parsed.data.token);
    if (!redeemed) {
      return res.status(401).json({ error: "LMS launch link is invalid, expired, or already used" });
    }

    const { launch, accessToken, appToken } = redeemed;
    const scenarios = await fileManager.getAllScenarios().catch(() => []);
    const scenario = scenarios.find((s: any) => s.id === launch.scenarioId);
    const personaName =
      scenario?.personas?.find((p: any) => p.id === launch.personaId)?.name ?? null;

    res.setHeader("Cache-Control", "no-store");
    res.json({
      launchId: launch.id,
      protocol: launch.protocol,
      appToken,
      accessToken,
      personaRunId: launch.personaRunId,
      scenarioId: launch.scenarioId,
      personaId: launch.personaId,
      language: launch.language,
      passingScore: launch.passingScore,
      lmsUserName: launch.lmsUserName,
      scenarioTitle: scenario?.title ?? launch.scenarioId,
      personaName,
      allowedOrigins: sanitizeOrigins(launch.allowedOrigins),
    });
  } catch (err) {
    console.error("[LMS Play] Redeem error:", err);
    res.status(500).json({ error: "Failed to redeem LMS launch link" });
  }
});

async function requireLmsAccess(req: any, res: Response, next: NextFunction) {
  const header = req.headers.authorization as string | undefined;
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const launch = token ? await resolveLmsAccessToken(token) : null;
  if (!launch) {
    return res.status(401).json({ error: "LMS access token is invalid or expired" });
  }
  req.lmsLaunch = launch;
  next();
}

// End LMS roleplay session and trigger durable AI feedback generation
lmsPublicRouter.post("/play/end", requireLmsAccess, async (req: any, res) => {
  const launch = req.lmsLaunch;
  try {
    await storage.updatePersonaRun(launch.personaRunId, { status: "completed" } as any);
    await storage.updateScenarioRun(launch.scenarioRunId, { status: "completed" } as any);

    const [runRow] = await db
      .select()
      .from(personaRuns)
      .where(eq(personaRuns.id, launch.personaRunId))
      .limit(1);

    let feedbackStatus = runRow?.feedbackStatus ?? "pending";

    if (feedbackStatus !== "completed" && feedbackStatus !== "generating") {
      const conversation = await storage.getConversation(launch.personaRunId);
      const scenarios = await fileManager.getAllScenarios();
      const scenarioObj = scenarios.find((s: any) => s.id === launch.scenarioId);
      const personaObj = scenarioObj?.personas?.find((p: any) => p.id === launch.personaId);
      const scenarioRun = await storage.getScenarioRun(launch.scenarioRunId);

      if (conversation && scenarioObj && personaObj) {
        const job = await enqueueFeedbackJob({
          conversationId: launch.personaRunId,
          conversation,
          scenario: scenarioObj,
          persona: personaObj,
          language: launch.language,
          evaluationHarnessSnapshot: (scenarioRun as any)?.evaluationHarnessSnapshot,
        });
        feedbackStatus = job.status;
      }
    }

    res.json({
      ok: true,
      launchId: launch.id,
      feedbackStatus,
    });
  } catch (err: any) {
    console.error("[LMS Play] End session error:", err);
    res.status(500).json({ error: err?.message || "Failed to end LMS session" });
  }
});

// Real-time AI score & completion polling endpoint for embedded LMS player (SCORM & LTI)
lmsPublicRouter.get("/play/result", requireLmsAccess, async (req: any, res) => {
  const launch = req.lmsLaunch;
  try {
    const [freshLaunch] = await db
      .select()
      .from(lmsLaunches)
      .where(eq(lmsLaunches.id, launch.id))
      .limit(1);

    const [runRow] = await db
      .select({ feedbackStatus: personaRuns.feedbackStatus })
      .from(personaRuns)
      .where(eq(personaRuns.id, launch.personaRunId))
      .limit(1);

    let current = freshLaunch ?? launch;
    const feedbackStatus = runRow?.feedbackStatus ?? (current.scoreRaw !== null ? "completed" : "pending");

    // If feedback is already persisted in `feedbacks` but not yet recorded on `lmsLaunches`, sync now.
    if (feedbackStatus === "completed" && current.scoreRaw === null) {
      const [fb] = await db
        .select()
        .from(feedbacks)
        .where(eq(feedbacks.personaRunId, launch.personaRunId))
        .limit(1);
      if (fb) {
        await recordLmsFeedbackAndPassback(launch.personaRunId, {
          overallScore: Number((fb as any).overallScore ?? 0),
          summary: (fb as any).summary ?? (fb as any).overallFeedback ?? "",
        });
        const [reloaded] = await db
          .select()
          .from(lmsLaunches)
          .where(eq(lmsLaunches.id, launch.id))
          .limit(1);
        if (reloaded) current = reloaded;
      }
    }

    res.setHeader("Cache-Control", "no-store");
    res.json({
      launchId: current.id,
      protocol: current.protocol,
      status: current.status,
      feedbackStatus,
      score: current.scoreRaw,
      maxScore: current.scoreMax ?? 100,
      passed: current.passed,
      passingScore: current.passingScore,
      summary: current.feedbackSummary,
      passbackStatus: current.passbackStatus,
      passbackError: current.passbackError,
      passbackSentAt: current.passbackSentAt,
      completedAt: current.completedAt,
    });
  } catch (err) {
    console.error("[LMS Play] Result lookup error:", err);
    res.status(500).json({ error: "Failed to fetch LMS result" });
  }
});

// ── 3. Admin LMS Management API (/api/admin/lms) ─────────────────────────────
export const lmsAdminRouter = Router();
lmsAdminRouter.use(isAuthenticated, requireAdminOrOperator);

lmsAdminRouter.get("/config", (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  res.json({
    baseUrl,
    oidcLoginUrl: `${baseUrl}/api/lms/lti/login`,
    launchUrl: `${baseUrl}/api/lms/lti/launch`,
    jwksUrl: `${baseUrl}/api/lms/lti/jwks`,
  });
});

// LTI 1.3 Platforms CRUD
const platformSchema = z.object({
  name: z.string().min(1).max(120),
  issuer: z.string().url(),
  clientId: z.string().min(1).max(255),
  deploymentId: z.string().max(255).optional().nullable(),
  authLoginUrl: z.string().url(),
  authTokenUrl: z.string().url(),
  jwksUrl: z.string().url(),
  defaultScenarioId: z.string().max(128).optional().nullable(),
  defaultPersonaId: z.string().max(128).optional().nullable(),
  passingScore: z.number().int().min(0).max(100).default(70),
  allowedOrigins: z.array(z.string()).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

lmsAdminRouter.get("/platforms", async (_req, res) => {
  const rows = await db.select().from(lmsLtiPlatforms).orderBy(desc(lmsLtiPlatforms.createdAt));
  res.json({ platforms: rows });
});

lmsAdminRouter.post("/platforms", async (req: any, res) => {
  const parsed = platformSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid platform configuration", details: parsed.error.flatten() });
  }
  try {
    const [created] = await db
      .insert(lmsLtiPlatforms)
      .values({
        ...parsed.data,
        allowedOrigins: sanitizeOrigins(parsed.data.allowedOrigins),
        createdBy: req.user?.id ?? null,
      })
      .returning();
    res.status(201).json({ platform: created });
  } catch (err: any) {
    if (err?.code === "23505") {
      return res.status(409).json({ error: "A platform with this issuer and client_id already exists." });
    }
    console.error("[LMS Admin] Create platform error:", err);
    res.status(500).json({ error: "Failed to create LTI platform" });
  }
});

lmsAdminRouter.patch("/platforms/:id", async (req, res) => {
  const parsed = platformSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid platform update", details: parsed.error.flatten() });
  }
  const updateData: Record<string, any> = { ...parsed.data, updatedAt: new Date() };
  if (parsed.data.allowedOrigins !== undefined) {
    updateData.allowedOrigins = sanitizeOrigins(parsed.data.allowedOrigins);
  }
  const [updated] = await db
    .update(lmsLtiPlatforms)
    .set(updateData)
    .where(eq(lmsLtiPlatforms.id, req.params.id))
    .returning();
  if (!updated) return res.status(404).json({ error: "Platform not found" });
  res.json({ platform: updated });
});

lmsAdminRouter.delete("/platforms/:id", async (req, res) => {
  const [deleted] = await db
    .delete(lmsLtiPlatforms)
    .where(eq(lmsLtiPlatforms.id, req.params.id))
    .returning();
  if (!deleted) return res.status(404).json({ error: "Platform not found" });
  res.json({ ok: true });
});

// SCORM Packages CRUD + ZIP Download
const scormPackageSchema = z.object({
  name: z.string().min(1).max(160),
  scenarioId: z.string().min(1).max(128),
  personaId: z.string().max(128).optional().nullable(),
  scormVersion: z.enum(SCORM_VERSIONS).default("1.2"),
  passingScore: z.number().int().min(0).max(100).default(70),
  language: z.string().min(2).max(16).default("ko"),
  difficulty: z.number().int().min(1).max(4).default(2),
  allowedOrigins: z.array(z.string()).optional().default([]),
});

lmsAdminRouter.get("/scorm-packages", async (_req, res) => {
  const rows = await db.select().from(lmsScormPackages).orderBy(desc(lmsScormPackages.createdAt));
  // Never expose raw launchSecret in list responses
  res.json({
    packages: rows.map(({ launchSecret: _secret, ...rest }) => rest),
  });
});

lmsAdminRouter.post("/scorm-packages", async (req: any, res) => {
  const parsed = scormPackageSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid SCORM package configuration", details: parsed.error.flatten() });
  }
  const launchSecret = `scs_${randomBytes(32).toString("base64url")}`;
  const [created] = await db
    .insert(lmsScormPackages)
    .values({
      ...parsed.data,
      allowedOrigins: sanitizeOrigins(parsed.data.allowedOrigins),
      launchSecret,
      createdBy: req.user?.id ?? null,
    })
    .returning();
  const { launchSecret: _secret, ...safe } = created;
  res.status(201).json({ package: safe });
});

lmsAdminRouter.delete("/scorm-packages/:id", async (req, res) => {
  const [deleted] = await db
    .delete(lmsScormPackages)
    .where(eq(lmsScormPackages.id, req.params.id))
    .returning();
  if (!deleted) return res.status(404).json({ error: "SCORM package not found" });
  res.json({ ok: true });
});

lmsAdminRouter.get("/scorm-packages/:id/download", async (req, res) => {
  const [pkg] = await db
    .select()
    .from(lmsScormPackages)
    .where(eq(lmsScormPackages.id, req.params.id))
    .limit(1);
  if (!pkg) return res.status(404).json({ error: "SCORM package not found" });

  const scenarios = await fileManager.getAllScenarios().catch(() => []);
  const scenario = scenarios.find((s: any) => s.id === pkg.scenarioId);
  const baseUrl = resolvePublicBaseUrl(req);

  const zipBuffer = buildScormZipBuffer({
    packageId: pkg.id,
    name: pkg.name,
    scenarioTitle: scenario?.title || pkg.scenarioId,
    scormVersion: pkg.scormVersion as any,
    passingScore: pkg.passingScore,
    language: pkg.language,
    launchSecret: pkg.launchSecret,
    appBaseUrl: baseUrl,
  });

  const safeSlug = pkg.name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "package";
  const filename = `roleplayx-scorm-${pkg.scormVersion}-${safeSlug}.zip`;
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(zipBuffer);
});

// Launches & Real-time Grade Passback History
lmsAdminRouter.get("/launches", async (_req, res) => {
  const rows = await db
    .select()
    .from(lmsLaunches)
    .orderBy(desc(lmsLaunches.createdAt))
    .limit(100);
  res.json({
    launches: rows.map(({ launchTokenHash: _l, accessTokenHash: _a, ...rest }) => rest),
  });
});

lmsAdminRouter.post("/launches/:id/retry-passback", async (req, res) => {
  const result = await sendLtiAgsScore(req.params.id);
  if (!result.ok) {
    return res.status(400).json(result);
  }
  res.json(result);
});
