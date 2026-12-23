import { Router } from "express";
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { toContentLocale } from "@shared/contentLocale";
import { localizeOrganizations } from "../services/localizedContent";
import { eq } from "drizzle-orm";
import { duplexConfigSchema } from '@shared/duplexMode';
import { storage } from "../storage";
import { db } from "../storage/db";
import { scenarios } from "@shared/schema";
import { isSystemAdmin } from "../middleware/authMiddleware";
import { asyncHandler, createHttpError } from "./routerHelpers";
import { VALID_REALTIME_MODEL_VALUES } from "../../shared/realtimeModels";
import { VIDEO_AVATAR_ACCESS_SETTING, parseBooleanSetting } from "../services/videoAvatarAccess";
import { parseAIModelPolicy, type AIFeature } from "../services/aiServiceFactory";
import { OpenRouterProvider, normalizeOpenRouterEndpoint, normalizeOpenRouterModel, type OpenRouterCatalogModel } from "../services/providers/openrouterProvider";
import {
  listObjectStorageMediaEntries,
  streamObjectStorageMediaArchive,
  NoObjectStorageMediaError,
} from "../services/objectStorageMediaArchive";

export default function createSystemAdminRouter(isAuthenticated: any) {
  const router = Router();
  let productionBackupRunning = false;
  let mediaBackupRunning = false;
  const catalogCache: { expiresAt: number; models: OpenRouterCatalogModel[] } = { expiresAt: 0, models: [] };
  const detailCache = new Map<string, { expiresAt: number; value: any }>();
  const CATALOG_TTL = 60_000;
  const DETAIL_TTL = 30_000;

  const openRouterConfig = () => {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) throw createHttpError(503, "OpenRouter deployment credential is not configured.");
    const configuredUrl = process.env.OPENROUTER_BASE_URL || OpenRouterProvider.DEFAULT_BASE_URL;
    let baseUrl: URL;
    try {
      baseUrl = new URL(configuredUrl);
      if (!["http:", "https:"].includes(baseUrl.protocol)) throw new Error("protocol");
    } catch {
      throw createHttpError(503, "OpenRouter deployment endpoint is invalid.");
    }
    return { apiKey, baseUrl: baseUrl.toString().replace(/\/$/, "") };
  };

  const upstreamJson = async (url: string, apiKey: string) => {
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) return await response.json();
      if (response.status === 401 || response.status === 403) {
        throw createHttpError(503, "OpenRouter rejected the deployment credential.");
      }
      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        throw createHttpError(503, "OpenRouter is temporarily unavailable. Please retry.");
      }
      throw createHttpError(503, "OpenRouter deployment endpoint rejected the request.");
    } catch (error) {
      if (error && typeof error === "object" && "status" in error) throw error;
      throw createHttpError(503, error instanceof Error && error.name === "TimeoutError"
        ? "The OpenRouter catalog request timed out. Please retry."
        : "OpenRouter could not be reached from this deployment.");
    }
  };

  const getCatalog = async (): Promise<OpenRouterCatalogModel[]> => {
    if (catalogCache.expiresAt > Date.now()) return catalogCache.models;
    const { apiKey, baseUrl } = openRouterConfig();
    const payload = await upstreamJson(`${baseUrl}/models`, apiKey);
    const models = (Array.isArray(payload?.data) ? payload.data : [])
      .map(normalizeOpenRouterModel)
      .filter((model: OpenRouterCatalogModel | null): model is OpenRouterCatalogModel => model !== null);
    catalogCache.models = models;
    catalogCache.expiresAt = Date.now() + CATALOG_TTL;
    return models;
  };

  const safeOpenRouterBaseUrl = () => {
    const configured = process.env.OPENROUTER_BASE_URL;
    if (!configured) return OpenRouterProvider.DEFAULT_BASE_URL;
    try {
      const url = new URL(configured);
      return `${url.origin}${url.pathname}`.replace(/\/$/, "");
    } catch {
      return "invalid deployment configuration";
    }
  };

  const policyFeatureBySettingKey: Record<string, AIFeature> = {
    model_conversation: "conversation",
    model_feedback: "feedback",
    model_strategy: "strategy",
    model_scenario: "scenario",
    model_realtime: "realtime",
    model_emotion: "emotion",
    model_translation: "translation",
    model_image: "image",
    model_video: "video",
    model_avatar_video: "avatar_video",
    model_evaluation: "evaluation",
    model_summarization: "summarization",
  };

  const validateAiSetting = (key: string, value: unknown) => {
    const feature = policyFeatureBySettingKey[key];
    if (!feature) return;
    const serializedValue = typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);
    let policy;
    try {
      policy = parseAIModelPolicy(serializedValue, feature);
    } catch (error) {
      throw createHttpError(400, error instanceof Error ? error.message : "Invalid AI model policy");
    }
    if (policy.provider === "openrouter" && ["realtime", "image", "video", "avatar_video"].includes(feature)) {
      throw createHttpError(400, `OpenRouter does not support the ${feature} feature; choose a direct provider`);
    }
    if (feature === "realtime" && !VALID_REALTIME_MODEL_VALUES.has(policy.model)) {
      throw createHttpError(400, `Invalid realtime model: "${policy.model}"`);
    }
  };

  const setEndOfDay = (date: Date): Date => {
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);
    return endOfDay;
  };

  router.post("/database-backup", isAuthenticated, isSystemAdmin, asyncHandler(async (_req, res) => {
    const databaseUrl = process.env.PRODUCTION_DATABASE_URL?.trim() || process.env.NEON_DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw createHttpError(503, "Production database backup is not configured.");
    }
    if (productionBackupRunning) {
      throw createHttpError(409, "A production database backup is already running.");
    }

    let connection: URL;
    try {
      connection = new URL(databaseUrl);
      if (!["postgres:", "postgresql:"].includes(connection.protocol) || !connection.hostname || !connection.pathname.slice(1)) {
        throw new Error("Invalid PostgreSQL connection URL");
      }
    } catch {
      throw createHttpError(503, "Production database backup configuration is invalid.");
    }

    productionBackupRunning = true;
    let tempDirectory: string | undefined;
    try {
      tempDirectory = await mkdtemp(join(tmpdir(), "roleplayx-db-backup-"));
      const backupPath = join(tempDirectory, "production.dump");
      const pgEnv = {
        PATH: process.env.PATH,
        PGHOST: connection.hostname,
        PGPORT: connection.port || "5432",
        PGUSER: decodeURIComponent(connection.username),
        PGPASSWORD: decodeURIComponent(connection.password),
        PGDATABASE: decodeURIComponent(connection.pathname.slice(1)),
        PGSSLMODE: connection.searchParams.get("sslmode") || "require",
        PGCONNECT_TIMEOUT: "15",
      };
      const dump = spawn("pg_dump", ["--format=custom", "--no-owner", "--no-acl", "--compress=6"], {
        env: pgEnv,
        stdio: ["ignore", "pipe", "ignore"],
      });
      const exitPromise = new Promise<void>((resolve, reject) => {
        dump.once("error", reject);
        dump.once("close", (code) => {
          if (code === 0) resolve();
          else reject(new Error("pg_dump exited unsuccessfully"));
        });
      });

      try {
        await Promise.all([
          pipeline(dump.stdout, createWriteStream(backupPath, { mode: 0o600 })),
          exitPromise,
        ]);
      } catch {
        dump.kill();
        await exitPromise.catch(() => undefined);
        throw createHttpError(503, "Could not create the production database backup.");
      }

      const backupStats = await stat(backupPath);
      if (backupStats.size === 0) {
        throw createHttpError(503, "The production database backup was empty.");
      }

      const filename = `roleplayx-production-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`;
      res.status(200);
      res.set({
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(backupStats.size),
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "X-Content-Type-Options": "nosniff",
      });

      productionBackupRunning = false;
      const cleanup = () => {
        if (tempDirectory) void rm(tempDirectory, { recursive: true, force: true }).catch(() => undefined);
        tempDirectory = undefined;
      };
      res.once("finish", cleanup);
      res.once("close", cleanup);
      createReadStream(backupPath).on("error", () => res.destroy()).pipe(res);
    } catch (error) {
      if (tempDirectory) await rm(tempDirectory, { recursive: true, force: true }).catch(() => undefined);
      productionBackupRunning = false;
      if (error && typeof error === "object" && "status" in error) throw error;
      throw createHttpError(503, "Could not create the production database backup. Check the server backup configuration.");
    }
  }));

  router.post("/database-backup/object-storage-media", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    if (mediaBackupRunning) {
      throw createHttpError(409, "A media backup is being prepared. Wait for it to finish before retrying.");
    }
    mediaBackupRunning = true;

    const abortController = new AbortController();
    let completed = false;
    const abortBackup = () => {
      if (!completed && !res.writableFinished && !abortController.signal.aborted) {
        abortController.abort();
      }
    };
    req.once("aborted", abortBackup);
    res.once("close", abortBackup);
    res.once("timeout", abortBackup);

    try {
      const entries = await listObjectStorageMediaEntries(abortController.signal);
      if (abortController.signal.aborted || res.destroyed || res.writableEnded) return;

      const filename = `roleplayx-object-storage-media-${new Date().toISOString().replace(/[:.]/g, "-")}.zip`;
      res.status(200).set({
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "X-Content-Type-Options": "nosniff",
        "X-Accel-Buffering": "no",
        "X-Backup-File-Count": String(entries.length),
      });
      res.flushHeaders();

      await streamObjectStorageMediaArchive(entries, res, abortController.signal);
      completed = true;
    } catch (error) {
      if (abortController.signal.aborted || res.destroyed || res.writableEnded) return;
      if (res.headersSent) {
        console.error("[MediaBackup] Streaming ZIP failed after headers were sent:", error);
        res.destroy();
        return;
      }
      if (error instanceof NoObjectStorageMediaError) throw createHttpError(404, error.message);
      throw createHttpError(503, "Could not create the Object Storage media backup. Check storage configuration.");
    } finally {
      req.removeListener("aborted", abortBackup);
      res.removeListener("close", abortBackup);
      res.removeListener("timeout", abortBackup);
      mediaBackupRunning = false;
    }
  }));

  router.get("/users", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const allUsers = await storage.getAllUsers();

    const usersWithoutPassword = allUsers.map(user => ({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tier: user.tier,
      isActive: user.isActive ?? true,
      profileImage: user.profileImage,
      lastLoginAt: user.lastLoginAt,
      assignedCompanyId: user.assignedCompanyId,
      assignedOrganizationId: user.assignedOrganizationId,
      assignedCategoryId: user.assignedCategoryId,
      isAnonymized: user.isAnonymized ?? false,
      anonymizedAt: user.anonymizedAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    }));

    res.json(usersWithoutPassword);
  }));

  router.patch("/users/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const { role, tier, isActive, assignedCompanyId, assignedOrganizationId, assignedCategoryId } = req.body;

    if (id === req.user?.id && role && role !== 'admin') {
      throw createHttpError(400, "Cannot change your own admin role");
    }

    const updates: { role?: string; tier?: string; isActive?: boolean; assignedCompanyId?: string | null; assignedOrganizationId?: string | null; assignedCategoryId?: string | null } = {};

    if (role !== undefined) {
      if (!['admin', 'operator', 'user'].includes(role)) {
        throw createHttpError(400, "Invalid role. Must be admin, operator, or user");
      }
      updates.role = role;
    }

    if (tier !== undefined) {
      if (!['bronze', 'silver', 'gold', 'platinum', 'diamond'].includes(tier)) {
        throw createHttpError(400, "Invalid tier");
      }
      updates.tier = tier;
    }

    if (isActive !== undefined) {
      updates.isActive = isActive;
    }

    if (assignedCompanyId !== undefined) updates.assignedCompanyId = assignedCompanyId;
    if (assignedOrganizationId !== undefined) updates.assignedOrganizationId = assignedOrganizationId;
    if (assignedCategoryId !== undefined) updates.assignedCategoryId = assignedCategoryId;

    if (Object.keys(updates).length === 0) {
      throw createHttpError(400, "No valid updates provided");
    }

    const updatedUser = await storage.adminUpdateUser(id, updates);

    res.json({
      id: updatedUser.id,
      email: updatedUser.email,
      name: updatedUser.name,
      role: updatedUser.role,
      tier: updatedUser.tier,
      isActive: updatedUser.isActive ?? true,
      profileImage: updatedUser.profileImage,
      lastLoginAt: updatedUser.lastLoginAt,
      assignedCompanyId: updatedUser.assignedCompanyId,
      assignedOrganizationId: updatedUser.assignedOrganizationId,
      assignedCategoryId: updatedUser.assignedCategoryId,
      isAnonymized: updatedUser.isAnonymized ?? false,
      anonymizedAt: updatedUser.anonymizedAt,
      createdAt: updatedUser.createdAt,
      updatedAt: updatedUser.updatedAt,
    });
  }));

  router.post("/users/:id/reset-password", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      throw createHttpError(400, "Password must be at least 6 characters");
    }

    const bcrypt = await import("bcryptjs");
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    const updatedUser = await storage.updateUser(id, { password: hashedPassword });

    res.json({
      success: true,
      message: "Password reset successfully",
      userId: updatedUser.id,
    });
  }));

  router.get("/companies", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const allCompanies = await storage.getAllCompanies();
    res.json(allCompanies);
  }));

  router.post("/companies", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { name, code, description, logo, isActive } = req.body;

    if (!name || name.trim() === "") {
      throw createHttpError(400, "Company name is required");
    }

    const company = await storage.createCompany({
      name: name.trim(),
      code: code?.trim() || null,
      description: description || null,
      logo: logo || null,
      isActive: isActive !== false,
    });

    res.json(company);
  }));

  router.patch("/companies/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { name, code, description, logo, isActive } = req.body;

    const updates: any = {};
    if (name !== undefined) updates.name = name.trim();
    if (code !== undefined) updates.code = code?.trim() || null;
    if (description !== undefined) updates.description = description;
    if (logo !== undefined) updates.logo = logo;
    if (isActive !== undefined) updates.isActive = isActive;

    if (Object.keys(updates).length === 0) {
      throw createHttpError(400, "No valid updates provided");
    }

    const company = await storage.updateCompany(id, updates);
    res.json(company);
  }));

  router.delete("/companies/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;

    const organizations = await storage.getOrganizationsByCompany(id);
    if (organizations.length > 0) {
      throw Object.assign(createHttpError(400, "Cannot delete company with organizations"), {
        organizations: organizations.map(o => ({ id: o.id, name: o.name }))
      });
    }

    await storage.deleteCompany(id);
    res.json({ success: true });
  }));

  router.get("/companies/:companyId/organizations", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { companyId } = req.params;
    const organizations = await storage.getOrganizationsByCompany(companyId);
    res.json(organizations);
  }));

  router.get("/organizations", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const [organizations, allCategories, activeScenarios] = await Promise.all([
      storage.getAllOrganizations(),
      storage.getAllCategories(),
      db
        .select({
          id: scenarios.id,
          categoryId: scenarios.categoryId,
          organizationId: scenarios.organizationId,
        })
        .from(scenarios)
        .where(eq(scenarios.isDeleted, false)),
    ]);

    const catToOrg = new Map<string, string>();
    for (const cat of allCategories) {
      if (cat.organizationId) catToOrg.set(String(cat.id), String(cat.organizationId));
    }

    const orgScenarioIds = new Map<string, Set<string>>();
    for (const sc of activeScenarios) {
      const ownerOrgId = sc.organizationId ?? (sc.categoryId ? catToOrg.get(String(sc.categoryId)) : undefined);
      if (!ownerOrgId) continue;
      let set = orgScenarioIds.get(ownerOrgId);
      if (!set) {
        set = new Set();
        orgScenarioIds.set(ownerOrgId, set);
      }
      set.add(sc.id);
    }

    const localized = await localizeOrganizations(organizations, toContentLocale(req.query.lang));
    res.json(localized.map((org) => ({
      ...org,
      contentCount: orgScenarioIds.get(String(org.id))?.size ?? 0,
    })));
  }));

  router.post("/organizations", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { companyId, name, code, description, isActive } = req.body;

    if (!companyId) {
      throw createHttpError(400, "Company ID is required");
    }
    if (!name || name.trim() === "") {
      throw createHttpError(400, "Organization name is required");
    }

    const organization = await storage.createOrganization({
      companyId,
      name: name.trim(),
      code: code?.trim() || null,
      description: description || null,
      isActive: isActive !== false,
    });

    res.json(organization);
  }));

  router.patch("/organizations/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { name, code, description, isActive } = req.body;

    const updates: any = {};
    if (name !== undefined) updates.name = name.trim();
    if (code !== undefined) updates.code = code?.trim() || null;
    if (description !== undefined) updates.description = description;
    if (isActive !== undefined) updates.isActive = isActive;

    if (Object.keys(updates).length === 0) {
      throw createHttpError(400, "No valid updates provided");
    }

    const organization = await storage.updateOrganization(id, updates);
    res.json(organization);
  }));

  router.delete("/organizations/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;

    const categories = await storage.getCategoriesByOrganization(id);
    if (categories.length > 0) {
      throw Object.assign(createHttpError(400, "Cannot delete organization with categories"), {
        categories: categories.map(c => ({ id: c.id, name: c.name }))
      });
    }

    await storage.deleteOrganization(id);
    res.json({ success: true });
  }));

  router.get("/users/:userId/operator-assignments", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const assignments = await storage.getOperatorAssignmentsByUser(userId);
    res.json(assignments);
  }));

  router.post("/operator-assignments", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { userId, companyId, organizationId } = req.body;

    if (!userId) {
      throw createHttpError(400, "User ID is required");
    }
    if (!companyId && !organizationId) {
      throw createHttpError(400, "Either company ID or organization ID is required");
    }

    const assignment = await storage.createOperatorAssignment({
      userId,
      companyId: companyId || null,
      organizationId: organizationId || null,
    });

    res.json(assignment);
  }));

  router.delete("/operator-assignments/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;
    await storage.deleteOperatorAssignment(id);
    res.json({ success: true });
  }));

  router.delete("/users/:userId/operator-assignments", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { userId } = req.params;
    await storage.deleteOperatorAssignmentsByUser(userId);
    res.json({ success: true });
  }));

  router.patch("/users/:userId/organization", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const { companyId, organizationId } = req.body;

    const user = await storage.updateUserCompanyOrganization(
      userId,
      companyId || null,
      organizationId || null
    );
    res.json(user);
  }));

  router.get("/settings", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const settings = await storage.getSystemSettings();
    res.json(settings);
  }));

  router.get("/settings/:category", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { category } = req.params;
    const settings = await storage.getSystemSettingsByCategory(category);
    res.json(settings);
  }));

  router.put("/settings", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    const { category, key, value, description } = req.body;

    if (!category || !key) {
      throw createHttpError(400, "Category and key are required");
    }
    if (category === 'voice_duplex') {
      let parsed;
      try { parsed = duplexConfigSchema.safeParse(typeof value === 'string' ? JSON.parse(value) : value); }
      catch { throw createHttpError(400, 'invalid_duplex_config'); }
      if (key !== 'config' || !parsed.success) throw createHttpError(400, 'invalid_duplex_config');
    }
    if (category === "live_avatar" || category === "live_avatar_policy" || category === "live_avatar_test_attempt" || category === "persona_avatar_creation_attempt" || category === "live_avatar_conversation") {
      throw createHttpError(400, "Use the dedicated live avatar settings endpoint");
    }

    validateAiSetting(key, value);
    if (category === VIDEO_AVATAR_ACCESS_SETTING.category && key === VIDEO_AVATAR_ACCESS_SETTING.key) {
      if (typeof value !== "boolean" && value !== "true" && value !== "false") {
        throw createHttpError(400, "operator_video_avatar_enabled must be a boolean");
      }
    }

    const user = req.user;
    const setting = await storage.upsertSystemSetting({
      category,
      key,
      value: category === VIDEO_AVATAR_ACCESS_SETTING.category && key === VIDEO_AVATAR_ACCESS_SETTING.key
        ? String(parseBooleanSetting(String(value)))
        : typeof value === 'object' ? JSON.stringify(value) : String(value),
      description,
      updatedBy: user?.id,
    });

    res.json(setting);
  }));

  router.put("/settings/batch", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    const { settings } = req.body;

    if (!Array.isArray(settings)) {
      throw createHttpError(400, "Settings must be an array");
    }

    const user = req.user;
    const savedSettings = [];

    // Validate all Duplex entries before any batch write can partially succeed.
    for (const setting of settings) {
      if (setting.category !== 'voice_duplex') continue;
      let parsed;
      try { parsed = duplexConfigSchema.safeParse(typeof setting.value === 'string' ? JSON.parse(setting.value) : setting.value); }
      catch { throw createHttpError(400, 'invalid_duplex_config'); }
      if (setting.key !== 'config' || !parsed.success) throw createHttpError(400, 'invalid_duplex_config');
    }

    for (const setting of settings) {
      const { category, key, value, description } = setting;

      if (!category || !key) {
        continue;
      }
      if (category === "live_avatar" || category === "live_avatar_policy" || category === "live_avatar_test_attempt" || category === "persona_avatar_creation_attempt" || category === "live_avatar_conversation") {
        throw createHttpError(400, "Use the dedicated live avatar settings endpoint");
      }

       validateAiSetting(key, value);
      if (category === VIDEO_AVATAR_ACCESS_SETTING.category && key === VIDEO_AVATAR_ACCESS_SETTING.key) {
        if (typeof value !== "boolean" && value !== "true" && value !== "false") {
          throw createHttpError(400, "operator_video_avatar_enabled must be a boolean");
        }
      }

      const saved = await storage.upsertSystemSetting({
        category,
        key,
        value: category === VIDEO_AVATAR_ACCESS_SETTING.category && key === VIDEO_AVATAR_ACCESS_SETTING.key
          ? String(parseBooleanSetting(String(value)))
          : typeof value === 'object' ? JSON.stringify(value) : String(value),
        description,
        updatedBy: user?.id,
      });
      savedSettings.push(saved);
    }

    res.json(savedSettings);
  }));

  router.delete("/settings/:category/:key", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { category, key } = req.params;
    await storage.deleteSystemSetting(category, key);
    res.json({ success: true });
  }));

  router.get("/plans", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const allPlans = await storage.getAllPlans();
    res.json(allPlans);
  }));

  router.put("/plans/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { name, tokenQuotaMonthly, priceUsdMonthly, features, isActive } = req.body;

    const updates: any = {};
    if (name !== undefined) updates.name = name;
    if (tokenQuotaMonthly !== undefined) updates.tokenQuotaMonthly = parseInt(tokenQuotaMonthly);
    if (priceUsdMonthly !== undefined) updates.priceUsdMonthly = parseFloat(priceUsdMonthly);
    if (features !== undefined) updates.features = features;
    if (isActive !== undefined) updates.isActive = isActive;

    if (Object.keys(updates).length === 0) {
      throw createHttpError(400, "No valid updates provided");
    }

    const updated = await storage.updatePlan(id, updates);
    res.json(updated);
  }));

  router.get("/api-keys-status", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const status = {
      gemini: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
      openai: !!process.env.OPENAI_API_KEY,
      openrouter: !!process.env.OPENROUTER_API_KEY,
      openrouterBaseUrl: safeOpenRouterBaseUrl(),
    };
    res.json(status);
  }));

  router.post("/openrouter-connection-check", isAuthenticated, isSystemAdmin, asyncHandler(async (_req, res) => {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      return res.json({ status: "credential", message: "OPENROUTER_API_KEY is not configured in the deployment." });
    }

    const configuredUrl = process.env.OPENROUTER_BASE_URL || OpenRouterProvider.DEFAULT_BASE_URL;
    let endpoint: URL;
    try {
      endpoint = new URL(configuredUrl);
      if (!["http:", "https:"].includes(endpoint.protocol)) throw new Error("unsupported protocol");
    } catch {
      return res.json({ status: "configuration", message: "OPENROUTER_BASE_URL must be a valid HTTP(S) URL." });
    }

    try {
      const response = await fetch(`${endpoint.toString().replace(/\/$/, "")}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) return res.json({ status: "connected", message: "OpenRouter responded successfully." });
      if (response.status === 401 || response.status === 403) {
        return res.json({ status: "credential", message: "OpenRouter rejected the deployment credential." });
      }
      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        return res.json({ status: "upstream-failure", message: `OpenRouter is temporarily unavailable (HTTP ${response.status}).` });
      }
      return res.json({ status: "configuration", message: `OpenRouter configuration was rejected (HTTP ${response.status}).` });
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === "TimeoutError";
      return res.json({
        status: "upstream-failure",
        message: isTimeout ? "The OpenRouter connection timed out." : "OpenRouter could not be reached from this deployment.",
      });
    }
  }));

  router.get("/openrouter/catalog", isAuthenticated, isSystemAdmin, asyncHandler(async (_req, res) => {
    const models = await getCatalog();
    res.set("Cache-Control", "private, max-age=60");
    res.json({ models, cachedUntil: new Date(catalogCache.expiresAt).toISOString() });
  }));

  router.get("/openrouter/models/:modelId(*)", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const modelId = req.params.modelId;
    if (!modelId || modelId.length > 300 || !/^[^/\s]+\/[^/\s]+$/.test(modelId)) {
      throw createHttpError(400, "Invalid OpenRouter model slug.");
    }
    const catalog = await getCatalog();
    if (!catalog.some((model: OpenRouterCatalogModel) => model.id === modelId)) {
      throw createHttpError(404, "That OpenRouter model is not available in the catalog.");
    }
    const cached = detailCache.get(modelId);
    if (cached && cached.expiresAt > Date.now()) return res.json(cached.value);
    const { apiKey, baseUrl } = openRouterConfig();
    const payload = await upstreamJson(`${baseUrl}/models/${modelId}/endpoints`, apiKey);
    const endpoints = (Array.isArray(payload?.data) ? payload.data : [])
      .map(normalizeOpenRouterEndpoint);
    const value = { modelId, endpoints };
    detailCache.set(modelId, { expiresAt: Date.now() + DETAIL_TTL, value });
    res.set("Cache-Control", "private, max-age=30");
    res.json(value);
  }));

  router.get("/ai-usage/summary", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { startDate, endDate } = req.query;

    let end = endDate ? new Date(endDate as string) : new Date();
    end = setEndOfDay(end);
    const start = startDate ? new Date(startDate as string) : new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);

    const summary = await storage.getAiUsageSummary(start, end);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(summary);
  }));

  router.get("/ai-usage/by-feature", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { startDate, endDate } = req.query;

    let end = endDate ? new Date(endDate as string) : new Date();
    end = setEndOfDay(end);
    const start = startDate ? new Date(startDate as string) : new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);

    const usageByFeature = await storage.getAiUsageByFeature(start, end);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(usageByFeature);
  }));

  router.get("/ai-usage/by-model", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { startDate, endDate } = req.query;

    let end = endDate ? new Date(endDate as string) : new Date();
    end = setEndOfDay(end);
    const start = startDate ? new Date(startDate as string) : new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);

    const usageByModel = await storage.getAiUsageByModel(start, end);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(usageByModel);
  }));

  router.get("/ai-usage/daily", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { startDate, endDate } = req.query;

    let end = endDate ? new Date(endDate as string) : new Date();
    end = setEndOfDay(end);
    const start = startDate ? new Date(startDate as string) : new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);

    const dailyUsage = await storage.getAiUsageDaily(start, end);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(dailyUsage);
  }));

  router.get("/anonymization-preview", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const setting = await storage.getSystemSetting('privacy', 'data_retention_days');
    const retentionDays = setting?.value ? (parseInt(setting.value, 10) || 365) : 365;

    const eligible = await storage.getUsersEligibleForAnonymization(retentionDays);

    const now = new Date();
    const nextRun = new Date(now);
    nextRun.setHours(24, 0, 0, 0);

    res.json({
      nextRunAt: nextRun.toISOString(),
      eligibleCount: eligible.length,
      retentionDays,
    });
  }));

  router.get("/ai-usage/logs", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const { startDate, endDate, limit } = req.query;

    let end = endDate ? new Date(endDate as string) : new Date();
    end = setEndOfDay(end);
    const start = startDate ? new Date(startDate as string) : new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
    const logLimit = limit ? parseInt(limit as string) : 100;

    const logs = await storage.getAiUsageLogs(start, end, logLimit);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(logs);
  }));

  router.get("/retention-preview", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const days = parseInt(req.query.days as string, 10);
    if (isNaN(days) || days < 30 || days > 3650) {
      throw createHttpError(400, "Invalid days parameter: must be between 30 and 3650");
    }
    const eligible = await storage.getUsersEligibleForAnonymization(days);
    res.json({ affectedCount: eligible.length });
  }));

  return router;
}
