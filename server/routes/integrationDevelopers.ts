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
import {
  agentApiKeys,
  agentKeyScenarios,
  auditLogs,
  integrationDevelopers,
  users,
  INTEGRATION_DEVELOPER_SCOPES,
  INTEGRATION_DEVELOPER_STATUSES,
} from "@shared/schema";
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
  allowedScenarioIds: z.array(z.string()).max(500).optional(),
  maxActiveKeys: z.number().int().min(1).max(20).optional(),
  reviewNote: z.string().max(500).optional(),
});

const MAX_RATE_LIMIT_PER_MINUTE = 60;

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

integrationRouter.post("/keys", asyncHandler(async (req: any, res) => {
  const account = await getAccount(req.user.id);
  if (!account || account.status !== "approved") {
    throw createHttpError(403, "관리자 승인 후에 API 키를 만들 수 있습니다.");
  }
  const parsed = createKeySchema.safeParse(req.body);
  if (!parsed.success) throw Object.assign(createHttpError(400, "Invalid input"), { details: parsed.error.flatten() });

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

  if (account.allowedScenarioIds.length > 0) {
    await db.insert(agentKeyScenarios).values(
      account.allowedScenarioIds.map((scenarioId) => ({ agentKeyId: newKey.id, scenarioId })),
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

adminIntegrationRouter.patch("/:userId", isSystemAdmin, asyncHandler(async (req: any, res) => {
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) throw Object.assign(createHttpError(400, "Invalid input"), { details: parsed.error.flatten() });
  const account = await getAccount(req.params.userId);
  if (!account) throw createHttpError(404, "Integration developer not found");

  const { status, allowedScenarioIds, maxActiveKeys, reviewNote } = parsed.data;
  const update: Partial<typeof integrationDevelopers.$inferInsert> = {
    reviewedByUserId: req.user.id,
    reviewedAt: new Date(),
  };
  if (status) update.status = status;
  if (allowedScenarioIds) update.allowedScenarioIds = Array.from(new Set(allowedScenarioIds));
  if (maxActiveKeys) update.maxActiveKeys = maxActiveKeys;
  if (reviewNote !== undefined) update.reviewNote = reviewNote;

  if (status === "approved" && (allowedScenarioIds ?? account.allowedScenarioIds).length === 0) {
    throw createHttpError(400, "승인하려면 사용할 수 있는 시나리오를 1개 이상 선택해 주세요.");
  }

  const [updated] = await db.update(integrationDevelopers).set(update)
    .where(eq(integrationDevelopers.userId, account.userId)).returning();

  let revokedKeys = 0;
  if (status === "suspended" || status === "rejected") {
    revokedKeys = await revokeActiveKeys(account.userId, req.user.id, `Integration account ${status}`);
  }

  // Keep existing keys in step with the account's scenario allowlist.
  if (allowedScenarioIds) {
    const ownKeys = await db.select({ id: agentApiKeys.id }).from(agentApiKeys)
      .where(and(eq(agentApiKeys.ownerUserId, account.userId), isNull(agentApiKeys.revokedAt)));
    for (const k of ownKeys) {
      await db.delete(agentKeyScenarios).where(eq(agentKeyScenarios.agentKeyId, k.id));
      if (update.allowedScenarioIds && update.allowedScenarioIds.length > 0) {
        await db.insert(agentKeyScenarios).values(
          update.allowedScenarioIds.map((scenarioId) => ({ agentKeyId: k.id, scenarioId })),
        );
      }
    }
  }

  await db.insert(auditLogs).values({
    actorUserId: req.user.id,
    organizationId: req.user.organizationId ?? req.user.id,
    action: "integration_developer.reviewed",
    targetType: "integration_developer",
    targetId: account.userId,
    metadata: { status, scenarioCount: allowedScenarioIds?.length, maxActiveKeys, revokedKeys },
    ip: req.ip ?? null,
    userAgent: req.headers["user-agent"] ?? null,
  });

  res.json({ account: updated, revokedKeys });
}));
