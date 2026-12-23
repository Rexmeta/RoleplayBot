import { Router } from "express";
import { z } from "zod";
import { storage } from "../storage";
import { fileManager } from "../services/fileManager";
import { isOperatorOrAdmin, isSystemAdmin } from "../middleware/authMiddleware";
import { asyncHandler, createHttpError } from "./routerHelpers";
import { db } from "../storage/db";
import { eq } from "drizzle-orm";
import { auditLogs, scenarios } from "@shared/schema";
import { detectContentLocale, toContentLocale } from "@shared/contentLocale";
import { localizeCategories, localizeOrganizations } from "../services/localizedContent";
import { checkOperatorCategoryAccess } from "./categoryAccess";

const BULK_ANONYMIZE_MAX = 500;
const bulkAnonymizeSchema = z.object({
  userIds: z.array(z.string().uuid("Each userId must be a valid UUID")).min(1, "userIds must be non-empty").max(BULK_ANONYMIZE_MAX, `Cannot anonymize more than ${BULK_ANONYMIZE_MAX} users at once`),
});

export default function createAdminOrganizationsRouter(isAuthenticated: any) {
  const router = Router();

  router.get("/api/categories", asyncHandler(async (req: any, res) => {
    const allCategories = await storage.getAllCategories();

    const scenarioCounts = await fileManager.getScenarioCountsByCategory();
    const categoriesWithCount = allCategories.map(category => ({
      ...category,
      scenarioCount: scenarioCounts.get(category.id) || 0
    }));

    res.json(await localizeCategories(categoriesWithCount, toContentLocale(req.query.lang)));
  }));

  router.post("/api/system-admin/categories", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    const { name, description, order } = req.body;

    if (!name || name.trim() === "") {
      throw createHttpError(400, "Category name is required");
    }

    try {
      const category = await storage.createCategory({
        name: name.trim(),
        description: description || null,
        order: order || 0,
      });
      res.json(category);
    } catch (error: any) {
      if (error.message?.includes("unique") || error.code === "23505") {
        throw createHttpError(400, "Category name already exists");
      }
      throw error;
    }
  }));

  router.patch("/api/system-admin/categories/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const { name, description, order } = req.body;

    const updates: any = {};
    if (name !== undefined) updates.name = name.trim();
    if (description !== undefined) updates.description = description;
    if (order !== undefined) updates.order = order;

    if (Object.keys(updates).length === 0) {
      throw createHttpError(400, "No valid updates provided");
    }

    try {
      const category = await storage.updateCategory(id, updates);
      res.json(category);
    } catch (error: any) {
      if (error.message?.includes("unique") || error.code === "23505") {
        throw createHttpError(400, "Category name already exists");
      }
      throw error;
    }
  }));

  router.delete("/api/system-admin/categories/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;

    const scenarios = await fileManager.getAllScenarios();
    const connectedScenarios = scenarios.filter((s: any) => s.categoryId === id);

    if (connectedScenarios.length > 0) {
      throw Object.assign(createHttpError(400, "Cannot delete category with connected scenarios"), {
        connectedScenarios: connectedScenarios.map((s: any) => ({ id: s.id, title: s.title }))
      });
    }

    const allUsers = await storage.getAllUsers();
    const assignedOperators = allUsers.filter(u => u.assignedCategoryId === id);

    if (assignedOperators.length > 0) {
      throw Object.assign(createHttpError(400, "Cannot delete category with assigned operators"), {
        assignedOperators: assignedOperators.map(u => ({ id: u.id, name: u.name, email: u.email }))
      });
    }

    await storage.deleteCategory(id);
    res.json({ success: true });
  }));

  router.get("/api/admin/organizations-with-hierarchy", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const organizations = await localizeOrganizations(await storage.getAllOrganizations(), toContentLocale(req.query.lang));
    const companies = await storage.getAllCompanies();

    const organizationsWithHierarchy = organizations.map(org => {
      const company = companies.find(c => c.id === org.companyId);
      return {
        ...org,
        company: company ? { id: company.id, name: company.name, code: company.code } : null,
      };
    });

    res.json(organizationsWithHierarchy);
  }));

  const isCompanyLevelOperator = (user: any): boolean => {
    return user.role === 'operator' &&
      user.assignedCompanyId &&
      !user.assignedOrganizationId &&
      !user.assignedCategoryId;
  };

  router.get("/api/admin/organizations", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const user = req.user;
    const organizations = await storage.getAllOrganizations();
    const companies = await storage.getAllCompanies();

    let filteredOrgs = organizations;

    if (user.role === 'operator') {
      if (isCompanyLevelOperator(user)) {
        filteredOrgs = organizations.filter(org => org.companyId === user.assignedCompanyId);
      } else if (user.assignedOrganizationId) {
        filteredOrgs = organizations.filter(org => org.id === user.assignedOrganizationId);
      } else {
        filteredOrgs = [];
      }
    }

    const organizationsWithHierarchy = filteredOrgs.map(org => {
      const company = companies.find(c => c.id === org.companyId);
      return {
        ...org,
        company: company ? { id: company.id, name: company.name, code: company.code } : null,
      };
    });

    res.json(await localizeOrganizations(organizationsWithHierarchy, toContentLocale(req.query.lang)));
  }));

  const assertOrganizationEditor = async (user: any, organizationId: string) => {
    if (user.role === 'operator' && !isCompanyLevelOperator(user)) {
      throw createHttpError(403, "Only company-level operators can update organizations");
    }
    const organization = await storage.getOrganization(organizationId);
    if (!organization) throw createHttpError(404, "Organization not found");
    if (user.role === 'operator' && organization.companyId !== user.assignedCompanyId) {
      throw createHttpError(403, "You can only update organizations in your assigned company");
    }
    return organization;
  };
  const requireLocale = (value: string) => {
    const locale = toContentLocale(value);
    if (locale !== value) throw createHttpError(400, "Unsupported language");
    return locale;
  };

  router.get("/api/admin/organizations/:id/translations", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    await assertOrganizationEditor(req.user, req.params.id);
    res.json(await storage.getOrganizationTranslations(req.params.id));
  }));

  router.put("/api/admin/organizations/:id/translations/:locale", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const organization = await assertOrganizationEditor(req.user, req.params.id);
    const locale = requireLocale(req.params.locale);
    const parsed = z.object({ name: z.string().trim().min(1), description: z.string().nullish() }).safeParse(req.body);
    if (!parsed.success) throw createHttpError(400, "Translated name is required");
    res.json(await storage.upsertOrganizationTranslation({
      organizationId: organization.id,
      locale,
      sourceLocale: detectContentLocale(organization.name, organization.description),
      name: parsed.data.name,
      description: parsed.data.description?.trim() || null,
    }));
  }));

  router.delete("/api/admin/organizations/:id/translations/:locale", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    await assertOrganizationEditor(req.user, req.params.id);
    await storage.deleteOrganizationTranslation(req.params.id, requireLocale(req.params.locale));
    res.json({ success: true });
  }));

  router.post("/api/admin/organizations", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const user = req.user;
    const { name, code, description, isActive } = req.body;

    if (user.role === 'operator' && !isCompanyLevelOperator(user)) {
      throw createHttpError(403, "Only company-level operators can create organizations");
    }

    const companyId = user.role === 'admin' ? req.body.companyId : user.assignedCompanyId;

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

  router.patch("/api/admin/organizations/:id", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const user = req.user;
    const { id } = req.params;
    const { name, code, description, isActive } = req.body;

    if (user.role === 'operator') {
      if (!isCompanyLevelOperator(user)) {
        throw createHttpError(403, "Only company-level operators can update organizations");
      }

      const organization = await storage.getOrganization(id);
      if (!organization || organization.companyId !== user.assignedCompanyId) {
        throw createHttpError(403, "You can only update organizations in your assigned company");
      }
    }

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

  router.delete("/api/admin/organizations/:id", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const user = req.user;
    const { id } = req.params;

    if (user.role === 'operator') {
      if (!isCompanyLevelOperator(user)) {
        throw createHttpError(403, "Only company-level operators can delete organizations");
      }

      const organization = await storage.getOrganization(id);
      if (!organization || organization.companyId !== user.assignedCompanyId) {
        throw createHttpError(403, "You can only delete organizations in your assigned company");
      }
    }

    const categories = await storage.getCategoriesByOrganization(id);
    if (categories.length > 0) {
      throw Object.assign(createHttpError(400, "Cannot delete organization with categories"), {
        categories: categories.map(c => ({ id: c.id, name: c.name }))
      });
    }

    await storage.deleteOrganization(id);
    res.json({ success: true });
  }));

  const getOperatorAccessibleOrganizations = async (user: any): Promise<string[]> => {
    if (user.role === 'admin') {
      const allOrgs = await storage.getAllOrganizations();
      return allOrgs.map(o => o.id);
    }
    if (user.role !== 'operator') return [];

    if (user.assignedCategoryId) {
      const cat = await storage.getCategory(user.assignedCategoryId);
      return cat?.organizationId ? [cat.organizationId] : [];
    }

    if (user.assignedOrganizationId) {
      return [user.assignedOrganizationId];
    }

    if (user.assignedCompanyId) {
      const allOrgs = await storage.getAllOrganizations();
      return allOrgs.filter(o => o.companyId === user.assignedCompanyId).map(o => o.id);
    }

    return [];
  };

  router.get("/api/admin/categories", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const user = req.user;

    console.log(`[Categories API] User: ${user.email}, role: ${user.role}, assignedCompanyId: ${user.assignedCompanyId}, assignedOrgId: ${user.assignedOrganizationId}, assignedCatId: ${user.assignedCategoryId}`);

    let [allCategories, organizations, companies, activeScenarios] = await Promise.all([
      storage.getAllCategories(),
      storage.getAllOrganizations(),
      storage.getAllCompanies(),
      db
        .select({ categoryId: scenarios.categoryId })
        .from(scenarios)
        .where(eq(scenarios.isDeleted, false)),
    ]);

    const categoryContentCounts = new Map<string, number>();
    for (const sc of activeScenarios) {
      if (!sc.categoryId) continue;
      const key = String(sc.categoryId);
      categoryContentCounts.set(key, (categoryContentCounts.get(key) ?? 0) + 1);
    }
    const lang = toContentLocale(req.query.lang);
    organizations = await localizeOrganizations(organizations, lang);

    console.log(`[Categories API] Total categories: ${allCategories.length}, Total orgs: ${organizations.length}`);

    if (user.role === 'operator') {
      if (user.assignedCategoryId) {
        allCategories = allCategories.filter(cat => cat.id === user.assignedCategoryId);
        console.log(`[Categories API] Category-level filter applied: ${allCategories.length} categories`);
      } else if (user.assignedOrganizationId) {
        allCategories = allCategories.filter(cat => cat.organizationId === user.assignedOrganizationId);
        console.log(`[Categories API] Org-level filter applied: ${allCategories.length} categories`);
      } else if (user.assignedCompanyId) {
        const companyOrgIds = organizations.filter(o => o.companyId === user.assignedCompanyId).map(o => o.id);
        console.log(`[Categories API] Company ${user.assignedCompanyId} has orgs: ${companyOrgIds.join(', ')}`);
        allCategories = allCategories.filter(cat => cat.organizationId && companyOrgIds.includes(cat.organizationId));
        console.log(`[Categories API] Company-level filter applied: ${allCategories.length} categories`);
      } else {
        console.log(`[Categories API] No assignments - returning empty array`);
        return res.json([]);
      }
    }

    const categoriesWithHierarchy = allCategories.map(category => {
      const org = organizations.find(o => o.id === category.organizationId);
      const company = org ? companies.find(c => c.id === org.companyId) : null;
      return {
        ...category,
        contentCount: categoryContentCounts.get(String(category.id)) ?? 0,
        organization: org ? { id: org.id, name: org.name, code: org.code } : null,
        company: company ? { id: company.id, name: company.name, code: company.code } : null,
      };
    });

    res.json(await localizeCategories(categoriesWithHierarchy, lang));
  }));

  router.post("/api/admin/categories", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { name, description, organizationId, order } = req.body;
    const user = req.user;

    if (!name || name.trim() === "") {
      throw createHttpError(400, "Category name is required");
    }

    let effectiveOrganizationId = organizationId || null;
    if (user.role === 'operator') {
      const accessibleOrgIds = await getOperatorAccessibleOrganizations(user);

      if (user.assignedCategoryId) {
        throw createHttpError(403, "Category-level operators cannot create new categories");
      }

      if (user.assignedOrganizationId) {
        effectiveOrganizationId = user.assignedOrganizationId;
      } else if (user.assignedCompanyId) {
        if (!organizationId || !accessibleOrgIds.includes(organizationId)) {
          throw createHttpError(400, "Please select a valid organization within your assigned company");
        }
        effectiveOrganizationId = organizationId;
      } else {
        throw createHttpError(403, "Operator must be assigned to create categories");
      }
    }

    try {
      const category = await storage.createCategory({
        name: name.trim(),
        description: description || null,
        organizationId: effectiveOrganizationId,
        order: Number.isFinite(Number(order)) ? Number(order) : 0,
      });
      res.json(category);
    } catch (error: any) {
      if (error.message?.includes("unique") || error.code === "23505") {
        throw createHttpError(400, "Category name already exists");
      }
      if (error.code === "23503") {
        throw createHttpError(400, "Selected organization does not exist");
      }
      throw error;
    }
  }));

  router.patch("/api/admin/categories/:id", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const { name, description, organizationId, order, isActive } = req.body;
    const user = req.user;

    if (user.role === 'operator') {
      const accessCheck = await checkOperatorCategoryAccess(user, id);
      if (!accessCheck.hasAccess) {
        throw createHttpError(403, accessCheck.error || "You cannot update this category");
      }
    }

    const updates: any = {};
    if (name !== undefined) updates.name = name.trim();
    if (description !== undefined) updates.description = description;
    if (organizationId !== undefined) {
      if (user.role === 'admin') {
        updates.organizationId = organizationId;
      } else if (user.role === 'operator' && user.assignedCompanyId && !user.assignedOrganizationId && !user.assignedCategoryId) {
        const accessibleOrgIds = await getOperatorAccessibleOrganizations(user);
        if (accessibleOrgIds.includes(organizationId)) {
          updates.organizationId = organizationId;
        } else {
          throw createHttpError(403, "You can only move categories to organizations within your assigned company");
        }
      }
    }
    if (order !== undefined) updates.order = order;
    if (isActive !== undefined) updates.isActive = isActive;

    if (Object.keys(updates).length === 0) {
      throw createHttpError(400, "No valid updates provided");
    }

    try {
      const category = await storage.updateCategory(id, updates);
      res.json(category);
    } catch (error: any) {
      if (error.message?.includes("unique") || error.code === "23505") {
        throw createHttpError(400, "Category name already exists");
      }
      throw error;
    }
  }));

  router.delete("/api/admin/categories/:id", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const user = req.user;

    if (user.role === 'operator') {
      if (user.assignedCategoryId) {
        throw createHttpError(403, "Category-level operators cannot delete categories");
      }

      const accessCheck = await checkOperatorCategoryAccess(user, id);
      if (!accessCheck.hasAccess) {
        throw createHttpError(403, accessCheck.error || "You cannot delete this category");
      }
    }

    const scenarios = await fileManager.getAllScenarios();
    const connectedScenarios = scenarios.filter((s: any) => s.categoryId === id);

    if (connectedScenarios.length > 0) {
      throw Object.assign(createHttpError(400, "Cannot delete category with connected scenarios"), {
        connectedScenarios: connectedScenarios.map((s: any) => ({ id: s.id, title: s.title }))
      });
    }

    const allUsers = await storage.getAllUsers();
    const assignedOperators = allUsers.filter(u => u.assignedCategoryId === id);

    if (assignedOperators.length > 0) {
      throw Object.assign(createHttpError(400, "Cannot delete category with assigned operators"), {
        assignedOperators: assignedOperators.map(u => ({ id: u.id, name: u.name, email: u.email }))
      });
    }

    await storage.deleteCategory(id);
    res.json({ success: true });
  }));

  router.get("/api/admin/users/:userId", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { userId } = req.params;
    const actor = req.user;

    const target = await storage.getUser(userId);
    if (!target) throw createHttpError(404, "User not found");

    if (actor.role === 'operator') {
      const operatorCompanyId = actor.assignedCompanyId;
      const operatorOrgId = actor.assignedOrganizationId;
      const operatorCatId = actor.assignedCategoryId;

      let hasAccess = false;
      if (operatorCatId) {
        hasAccess = target.assignedCategoryId === operatorCatId;
      } else if (operatorOrgId) {
        hasAccess = target.organizationId === operatorOrgId;
      } else if (operatorCompanyId) {
        hasAccess = target.companyId === operatorCompanyId;
      }

      if (!hasAccess) {
        throw createHttpError(403, "Access denied: user is outside your jurisdiction");
      }
    }

    res.json({ id: target.id, name: target.name });
  }));

  router.post("/api/admin/users/:userId/anonymize", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { userId } = req.params;
    const actor = req.user;

    const target = await storage.getUser(userId);
    if (!target) throw createHttpError(404, "User not found");

    if (target.isAnonymized) {
      throw createHttpError(400, "User is already anonymized");
    }

    if (target.role !== 'user') {
      throw createHttpError(400, "Only trainee (user role) accounts can be anonymized");
    }

    if (actor.role === 'operator') {
      const operatorCompanyId = actor.assignedCompanyId;
      const operatorOrgId = actor.assignedOrganizationId;
      const operatorCatId = actor.assignedCategoryId;

      let hasAccess = false;
      if (operatorCatId) {
        hasAccess = target.assignedCategoryId === operatorCatId;
      } else if (operatorOrgId) {
        hasAccess = target.organizationId === operatorOrgId;
      } else if (operatorCompanyId) {
        hasAccess = target.companyId === operatorCompanyId;
      }

      if (!hasAccess) {
        throw createHttpError(403, "You can only anonymize users within your jurisdiction");
      }
    }

    const anonymized = await storage.anonymizeUser(userId, actor.id, 'manual');

    await db.insert(auditLogs).values({
      actorUserId: actor.id,
      organizationId: target.organizationId ?? null,
      action: 'anonymize_user',
      targetType: 'user',
      targetId: userId,
      metadata: {
        triggerType: 'manual',
        actorRole: actor.role,
      },
    });

    res.json({
      id: anonymized.id,
      name: anonymized.name,
      email: anonymized.email,
      isAnonymized: anonymized.isAnonymized,
      anonymizedAt: anonymized.anonymizedAt,
    });
  }));

  router.post("/api/admin/users/bulk-anonymize", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const actor = req.user;
    const parsed = bulkAnonymizeSchema.safeParse(req.body);
    if (!parsed.success) {
      throw createHttpError(400, parsed.error.issues[0]?.message ?? "Invalid request body");
    }
    const { userIds } = parsed.data;

    const succeeded: string[] = [];
    const failed: { userId: string; reason: string }[] = [];

    for (const userId of userIds) {
      try {
        const target = await storage.getUser(userId);
        if (!target) { failed.push({ userId, reason: "User not found" }); continue; }
        if (target.isAnonymized) { failed.push({ userId, reason: "Already anonymized" }); continue; }
        if (target.role !== 'user') { failed.push({ userId, reason: "Only trainee accounts can be anonymized" }); continue; }

        if (actor.role === 'operator') {
          const operatorCatId = actor.assignedCategoryId;
          const operatorOrgId = actor.assignedOrganizationId;
          const operatorCompanyId = actor.assignedCompanyId;
          let hasAccess = false;
          if (operatorCatId) { hasAccess = target.assignedCategoryId === operatorCatId; }
          else if (operatorOrgId) { hasAccess = target.organizationId === operatorOrgId; }
          else if (operatorCompanyId) { hasAccess = target.companyId === operatorCompanyId; }
          if (!hasAccess) { failed.push({ userId, reason: "Outside your jurisdiction" }); continue; }
        }

        await storage.anonymizeUser(userId, actor.id, 'manual');
        succeeded.push(userId);

        // Audit log failure must NOT count as anonymization failure — user is already anonymized
        try {
          await db.insert(auditLogs).values({
            actorUserId: actor.id,
            organizationId: target.organizationId ?? null,
            action: 'anonymize_user',
            targetType: 'user',
            targetId: userId,
            metadata: { triggerType: 'manual_bulk', actorRole: actor.role },
          });
        } catch (auditErr: any) {
          console.error(`[bulk-anonymize] Audit log failed for ${userId}:`, auditErr?.message);
        }
      } catch (err: any) {
        failed.push({ userId, reason: err?.message || "Unknown error" });
      }
    }

    res.json({ succeeded, failed });
  }));

  router.get("/api/public/companies", asyncHandler(async (req, res) => {
    const companies = await storage.getAllCompanies();
    res.json(companies.filter((c: any) => c.isActive !== false).map((c: any) => ({ id: c.id, name: c.name })));
  }));

  router.get("/api/public/organizations", asyncHandler(async (req, res) => {
    const companyId = req.query.companyId as string | undefined;
    const allOrgs = await storage.getAllOrganizations();
    const filtered = allOrgs.filter((o: any) => o.isActive !== false && (!companyId || String(o.companyId) === companyId));
    const localized = await localizeOrganizations(filtered, toContentLocale(req.query.lang));
    res.json(localized.map((o: any) => ({ id: o.id, name: o.name, companyId: o.companyId })));
  }));

  return router;
}
