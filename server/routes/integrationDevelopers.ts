/**
 * Self-service Agent API access for external-service developers.
 * - A user may apply (at sign-up or later); an admin approves and sets the scenario allowlist.
 * - Approved developers create/revoke only their own keys, with a fixed low-privilege scope set.
 * - Admins list and review accounts; suspending or rejecting an account revokes its active keys.
 */
import { Router } from "express";
import { z } from "zod";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, storage } from "../storage";
import { scenarios } from "@shared/schema";
import {
  agentApiKeys,
  agentKeyScenarios,
  auditLogs,
  integrationDevelopers,
  users,
  INTEGRATION_DEVELOPER_SCOPES,
  INTEGRATION_DEVELOPER_STATUSES,
} from "@shared/schema";
import { getMemberAccessibleCategoryIds } from "../services/scenarioAccess";
import { isSystemAdmin } from "../middleware/authMiddleware";
import { asyncHandler, createHttpError } from "./routerHelpers";
import { generateAgentApiKey, computeExpiryDate } from "../utils/agentApiKey";
import { sanitizeOrigins } from "../services/agentPlayLink";

export const integrationApplicationSchema = z.object({
  serviceName: z.string().trim().min(1, "서비스 이름을 입력해주세요").max(100),
  purpose: z.string().trim().max(1000).default(""),
});

const createKeySchema = z.object({
  name: z.string().trim().min(1).max(200),
  allowedOrigins: z.array(z.string().url()).max(20).default([]),
  expiresInDays: z.number().int().min(1).max(365).default(90),
});

const originsSchema = z.object({ origins: z.array(z.string().url()).max(20) });

const reviewSchema = z.object({
  status: z.enum(INTEGRATION_DEVELOPER_STATUSES).optional(),
  maxActiveKeys: z.number().int().min(1).max(20).optional(),
  reviewNote: z.string().max(500).optional(),
});

const MAX_RATE_LIMIT_PER_MINUTE = 60;

// Admin-defined pool of scenarios members may pick from. Absent setting = every scenario (initial default).
const POOL_CATEGORY = "integration";
const POOL_KEY = "selectable_scenarios";
type ScenarioPool = { mode: "all" } | { mode: "list"; ids: string[] };

const poolSchema = z.union([
  z.object({ mode: z.literal("all") }),
  z.object({ mode: z.literal("list"), ids: z.array(z.string()).max(1000) }),
]);

async function getPool(): Promise<ScenarioPool> {
  const setting = await storage.getSystemSetting(POOL_CATEGORY, POOL_KEY);
  if (!setting) return { mode: "all" };
  try {
    const parsed = poolSchema.safeParse(JSON.parse(setting.value));
    if (parsed.success) return parsed.data;
  } catch {
    // fall through to the safe, explicit error below
  }
  throw createHttpError(500, "연동 시나리오 범위 설정을 읽을 수 없습니다. 관리자에게 문의해 주세요.");
}

const scenarioColumns = {
  id: scenarios.id,
  title: scenarios.title,
  categoryId: scenarios.categoryId,
  isPublic: scenarios.isPublic,
  isExternalPublic: scenarios.isExternalPublic,
};

/** Scenarios the admin pool card can choose from (excludes the always-on external set). */
async function listAllScenarios() {
  const rows = await db.select(scenarioColumns).from(scenarios).where(eq(scenarios.isDeleted, false));
  return rows.filter((sc) => !sc.isExternalPublic).map(({ id, title }) => ({ id, title }));
}

/** Always-on scenarios offered to every external connection. */
async function listExternalPublicScenarios() {
  const rows = await db
    .select({ id: scenarios.id, title: scenarios.title })
    .from(scenarios)
    .where(and(eq(scenarios.isExternalPublic, true), eq(scenarios.isDeleted, false)));
  return rows;
}

/** Scenarios this member may pick: inside the admin pool AND permitted through their organization. */
async function listSelectableScenarios(userId: string) {
  const [pool, rows, user] = await Promise.all([
    getPool(),
    db.select(scenarioColumns).from(scenarios).where(eq(scenarios.isDeleted, false)),
    storage.getUser(userId),
  ]);
  const accessible = await getMemberAccessibleCategoryIds(user);
  const poolIds = pool.mode === "list" ? new Set(pool.ids) : null;
  const categorySet = accessible === null ? null : new Set(accessible);
  return rows
    .filter((sc) => !sc.isExternalPublic && sc.isPublic)
    .filter((sc) => !poolIds || poolIds.has(sc.id))
    .filter((sc) => !categorySet || (sc.categoryId !== null && categorySet.has(sc.categoryId)))
    .map(({ id, title }) => ({ id, title }));
}

async function setKeyScenarios(ownerUserId: string, scenarioIds: string[]) {
  const ownKeys = await db.select({ id: agentApiKeys.id }).from(agentApiKeys)
    .where(and(eq(agentApiKeys.ownerUserId, ownerUserId), isNull(agentApiKeys.revokedAt)));
  for (const k of ownKeys) {
    await db.delete(agentKeyScenarios).where(eq(agentKeyScenarios.agentKeyId, k.id));
    if (scenarioIds.length > 0) {
      await db.insert(agentKeyScenarios).values(scenarioIds.map((scenarioId) => ({ agentKeyId: k.id, scenarioId })));
    }
  }
}

export async function createIntegrationApplication(userId: string, input: z.infer<typeof integrationApplicationSchema>) {
  const [row] = await db
    .insert(integrationDevelopers)
    .values({ userId, serviceName: input.serviceName, purpose: input.purpose })
    .onConflictDoNothing()
    .returning();
  return row ?? null;
}

async function revokeActiveKeys(ownerUserId: string, actorUserId: string, reason: string) {
  const revoked = await db
    .update(agentApiKeys)
    .set({ revokedAt: new Date(), revokedByUserId: actorUserId, revocationReason: reason, isActive: false })
    .where(and(eq(agentApiKeys.ownerUserId, ownerUserId), isNull(agentApiKeys.revokedAt)))
    .returning({ id: agentApiKeys.id });
  return revoked.length;
}

async function getAccount(userId: string) {
  const [row] = await db.select().from(integrationDevelopers).where(eq(integrationDevelopers.userId, userId)).limit(1);
  return row ?? null;
}

function publicKey(k: typeof agentApiKeys.$inferSelect) {
  return {
    id: k.id,
    name: k.name,
    keyPrefix: k.keyPrefix,
    scopes: k.scopes,
    allowedOrigins: k.allowedOrigins ?? [],
    rateLimitPerMinute: k.rateLimitPerMinute,
    isActive: k.isActive && !k.revokedAt,
    expiresAt: k.expiresAt,
    lastUsedAt: k.lastUsedAt,
    revokedAt: k.revokedAt,
    createdAt: k.createdAt,
  };
}

// ── Developer-facing routes (mounted at /api/integration) ───────────────────
export const integrationRouter = Router();

integrationRouter.get("/me", asyncHandler(async (req: any, res) => {
  const account = await getAccount(req.user.id);
  res.json({ account });
}));

integrationRouter.post("/apply", asyncHandler(async (req: any, res) => {
  const parsed = integrationApplicationSchema.safeParse(req.body);
  if (!parsed.success) throw Object.assign(createHttpError(400, "Invalid input"), { details: parsed.error.flatten() });
  const existing = await getAccount(req.user.id);
  if (existing) throw createHttpError(409, "이미 신청한 계정입니다.");
  const account = await createIntegrationApplication(req.user.id, parsed.data);
  res.status(201).json({ account });
}));

integrationRouter.get("/keys", asyncHandler(async (req: any, res) => {
  const account = await getAccount(req.user.id);
  if (!account) throw createHttpError(403, "외부 서비스 연동을 신청하지 않은 계정입니다.");
  const keys = await db
    .select()
    .from(agentApiKeys)
    .where(eq(agentApiKeys.ownerUserId, req.user.id))
    .orderBy(desc(agentApiKeys.createdAt));
  res.json({ keys: keys.map(publicKey), allowedScenarioCount: account.allowedScenarioIds.length });
}));

integrationRouter.get("/scenarios", asyncHandler(async (req: any, res) => {
  const account = await getAccount(req.user.id);
  if (!account) throw createHttpError(403, "외부 서비스 연동을 신청하지 않은 계정입니다.");
  const [selectable, included] = await Promise.all([listSelectableScenarios(req.user.id), listExternalPublicScenarios()]);
  const ok = new Set(selectable.map((sc) => sc.id));
  res.json({
    scenarios: selectable,
    selectedIds: account.allowedScenarioIds.filter((id) => ok.has(id)),
    included,
  });
}));

integrationRouter.put("/scenarios", asyncHandler(async (req: any, res) => {
  const account = await getAccount(req.user.id);
  if (!account) throw createHttpError(403, "외부 서비스 연동을 신청하지 않은 계정입니다.");
  const parsed = z.object({ scenarioIds: z.array(z.string()).max(1000) }).safeParse(req.body);
  if (!parsed.success) throw Object.assign(createHttpError(400, "Invalid input"), { details: parsed.error.flatten() });
  const selectable = new Set((await listSelectableScenarios(req.user.id)).map((sc) => sc.id));
  const ids = Array.from(new Set(parsed.data.scenarioIds));
  if (ids.some((id) => !selectable.has(id))) {
    throw createHttpError(400, "선택할 수 없는 시나리오가 포함되어 있습니다.");
  }
  await db.update(integrationDevelopers).set({ allowedScenarioIds: ids }).where(eq(integrationDevelopers.userId, account.userId));
  await setKeyScenarios(account.userId, ids);
  res.json({ selectedIds: ids });
}));

integrationRouter.post("/keys", asyncHandler(async (req: any, res) => {
  const account = await getAccount(req.user.id);
  if (!account || account.status !== "approved") {
    throw createHttpError(403, "관리자 승인 후에 API 키를 만들 수 있습니다.");
  }
  const parsed = createKeySchema.safeParse(req.body);
  if (!parsed.success) throw Object.assign(createHttpError(400, "Invalid input"), { details: parsed.error.flatten() });

  // Scenarios chosen earlier are re-checked against current permissions; the always-on external set needs no selection.
  const selectable = new Set((await listSelectableScenarios(req.user.id)).map((sc) => sc.id));
  const scenarioIds = account.allowedScenarioIds.filter((id) => selectable.has(id));

  const activeKeys = await db
    .select({ id: agentApiKeys.id, expiresAt: agentApiKeys.expiresAt })
    .from(agentApiKeys)
    .where(and(eq(agentApiKeys.ownerUserId, req.user.id), isNull(agentApiKeys.revokedAt)));
  const now = Date.now();
  const liveCount = activeKeys.filter((k) => !k.expiresAt || k.expiresAt.getTime() > now).length;
  if (liveCount >= account.maxActiveKeys) {
    throw createHttpError(409, `사용 중인 키는 최대 ${account.maxActiveKeys}개까지 만들 수 있습니다. 쓰지 않는 키를 폐기해 주세요.`);
  }

  const user = await storage.getUser(req.user.id);
  const organizationId = user?.organizationId ?? user?.companyId ?? req.user.id;
  const { fullKey, keyHash, keyPrefix } = generateAgentApiKey("live");

  const [newKey] = await db
    .insert(agentApiKeys)
    .values({
      name: parsed.data.name,
      keyHash,
      keyPrefix,
      environment: "live",
      ownerUserId: req.user.id,
      organizationId,
      scopes: [...INTEGRATION_DEVELOPER_SCOPES],
      allowedIps: [],
      allowedOrigins: sanitizeOrigins(parsed.data.allowedOrigins),
      rateLimitPerMinute: MAX_RATE_LIMIT_PER_MINUTE,
      expiresAt: computeExpiryDate(parsed.data.expiresInDays),
      isActive: true,
    })
    .returning();

  if (scenarioIds.length > 0) {
    await db.insert(agentKeyScenarios).values(
      scenarioIds.map((scenarioId) => ({ agentKeyId: newKey.id, scenarioId })),
    );
  }

  await db.insert(auditLogs).values({
    actorUserId: req.user.id,
    organizationId,
    action: "agent_api_key.created",
    targetType: "agent_api_key",
    targetId: newKey.id,
    metadata: { name: newKey.name, selfService: true, scopes: newKey.scopes },
    ip: req.ip ?? null,
    userAgent: req.headers["user-agent"] ?? null,
  });

  // The full key is returned once and never stored.
  res.status(201).json({ ...publicKey(newKey), apiKey: fullKey });
}));

async function ownKey(req: any) {
  const [key] = await db
    .select()
    .from(agentApiKeys)
    .where(and(eq(agentApiKeys.id, req.params.id), eq(agentApiKeys.ownerUserId, req.user.id)))
    .limit(1);
  if (!key) throw createHttpError(404, "API key not found");
  return key;
}

integrationRouter.patch("/keys/:id/origins", asyncHandler(async (req: any, res) => {
  const key = await ownKey(req);
  const parsed = originsSchema.safeParse(req.body);
  if (!parsed.success) throw Object.assign(createHttpError(400, "Invalid input"), { details: parsed.error.flatten() });
  const allowedOrigins = sanitizeOrigins(parsed.data.origins);
  await db.update(agentApiKeys).set({ allowedOrigins }).where(eq(agentApiKeys.id, key.id));
  res.json({ allowedOrigins });
}));

integrationRouter.post("/keys/:id/revoke", asyncHandler(async (req: any, res) => {
  const key = await ownKey(req);
  if (key.revokedAt) throw createHttpError(409, "이미 폐기된 키입니다.");
  await db
    .update(agentApiKeys)
    .set({ revokedAt: new Date(), revokedByUserId: req.user.id, revocationReason: "Revoked by owner", isActive: false })
    .where(eq(agentApiKeys.id, key.id));
  await db.insert(auditLogs).values({
    actorUserId: req.user.id,
    organizationId: key.organizationId,
    action: "agent_api_key.revoked",
    targetType: "agent_api_key",
    targetId: key.id,
    metadata: { selfService: true },
    ip: req.ip ?? null,
    userAgent: req.headers["user-agent"] ?? null,
  });
  res.json({ success: true });
}));

// ── Admin routes (mounted at /api/admin/integration-developers) ─────────────
export const adminIntegrationRouter = Router();

adminIntegrationRouter.get("/", isSystemAdmin, asyncHandler(async (_req, res) => {
  const rows = await db
    .select({ account: integrationDevelopers, email: users.email, name: users.name })
    .from(integrationDevelopers)
    .innerJoin(users, eq(users.id, integrationDevelopers.userId))
    .orderBy(desc(integrationDevelopers.createdAt));
  const ids = rows.map((r) => r.account.userId);
  const keys = ids.length
    ? await db.select({ owner: agentApiKeys.ownerUserId, revokedAt: agentApiKeys.revokedAt })
        .from(agentApiKeys).where(inArray(agentApiKeys.ownerUserId, ids))
    : [];
  res.json(rows.map((r) => ({
    ...r.account,
    email: r.email,
    userName: r.name,
    activeKeyCount: keys.filter((k) => k.owner === r.account.userId && !k.revokedAt).length,
  })));
}));

adminIntegrationRouter.get("/scenario-pool", isSystemAdmin, asyncHandler(async (_req, res) => {
  const [pool, all] = await Promise.all([getPool(), listAllScenarios()]);
  res.json({ pool, scenarios: all });
}));

adminIntegrationRouter.put("/scenario-pool", isSystemAdmin, asyncHandler(async (req: any, res) => {
  const parsed = poolSchema.safeParse(req.body);
  if (!parsed.success) throw Object.assign(createHttpError(400, "Invalid input"), { details: parsed.error.flatten() });
  const all = await listAllScenarios();
  const known = new Set(all.map((sc) => sc.id));
  const pool: ScenarioPool = parsed.data.mode === "all"
    ? { mode: "all" }
    : { mode: "list", ids: Array.from(new Set(parsed.data.ids)).filter((id) => known.has(id)) };

  await storage.upsertSystemSetting({
    category: POOL_CATEGORY,
    key: POOL_KEY,
    value: JSON.stringify(pool),
    description: "외부 서비스 연동 회원이 선택할 수 있는 시나리오 범위",
    updatedBy: req.user.id,
  });

  // Members' saved choices and their active keys must never exceed the new pool.
  let trimmedAccounts = 0;
  if (pool.mode === "list") {
    const allowed = new Set(pool.ids);
    const accounts = await db.select().from(integrationDevelopers);
    for (const acc of accounts) {
      const kept = acc.allowedScenarioIds.filter((id) => allowed.has(id));
      if (kept.length !== acc.allowedScenarioIds.length) {
        await db.update(integrationDevelopers).set({ allowedScenarioIds: kept }).where(eq(integrationDevelopers.userId, acc.userId));
        await setKeyScenarios(acc.userId, kept);
        trimmedAccounts += 1;
      }
    }
  }

  await db.insert(auditLogs).values({
    actorUserId: req.user.id,
    organizationId: req.user.organizationId ?? req.user.id,
    action: "integration_developer.scenario_pool_updated",
    targetType: "integration_developer",
    targetId: "scenario_pool",
    metadata: { mode: pool.mode, count: pool.mode === "list" ? pool.ids.length : undefined, trimmedAccounts },
    ip: req.ip ?? null,
    userAgent: req.headers["user-agent"] ?? null,
  });
  res.json({ pool, trimmedAccounts });
}));

adminIntegrationRouter.patch("/:userId", isSystemAdmin, asyncHandler(async (req: any, res) => {
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) throw Object.assign(createHttpError(400, "Invalid input"), { details: parsed.error.flatten() });
  const account = await getAccount(req.params.userId);
  if (!account) throw createHttpError(404, "Integration developer not found");

  const { status, maxActiveKeys, reviewNote } = parsed.data;
  const update: Partial<typeof integrationDevelopers.$inferInsert> = {
    reviewedByUserId: req.user.id,
    reviewedAt: new Date(),
  };
  if (status) update.status = status;
  if (maxActiveKeys) update.maxActiveKeys = maxActiveKeys;
  if (reviewNote !== undefined) update.reviewNote = reviewNote;

  const [updated] = await db.update(integrationDevelopers).set(update)
    .where(eq(integrationDevelopers.userId, account.userId)).returning();

  let revokedKeys = 0;
  if (status === "suspended" || status === "rejected") {
    revokedKeys = await revokeActiveKeys(account.userId, req.user.id, `Integration account ${status}`);
  }

  await db.insert(auditLogs).values({
    actorUserId: req.user.id,
    organizationId: req.user.organizationId ?? req.user.id,
    action: "integration_developer.reviewed",
    targetType: "integration_developer",
    targetId: account.userId,
    metadata: { status, maxActiveKeys, revokedKeys },
    ip: req.ip ?? null,
    userAgent: req.headers["user-agent"] ?? null,
  });

  res.json({ account: updated, revokedKeys });
}));
