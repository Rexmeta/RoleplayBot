import { Router } from "express";
import { z } from "zod";
import { storage } from "../storage";
import { isOperatorOrAdmin } from "../middleware/authMiddleware";
import { asyncHandler, createHttpError } from "./routerHelpers";
import { mediaStorage } from "../services/mediaStorage";
import {
  BUILTIN_PERSONA_IMAGE_TEMPLATES,
  ENGLISH_DIVERSITY_PRESETS,
  PERSONA_EMOTION_KO_KEYS,
  PERSONA_EMOTION_EN_KEYS,
  organizationPersonaImageSettingsInputSchema,
} from "../../shared/personaImageTemplates";

const uploadOrgPersonaImageSchema = z.object({
  personaId: z.string().trim().min(1).max(128),
  gender: z.enum(["male", "female"]),
  emotion: z.string().trim().min(1).max(32),
  imageData: z.string().min(1),
});

export default function createAdminPersonaImageSettingsRouter(isAuthenticated: any) {
  const router = Router();

  const assertOrganizationScope = async (user: any, organizationId: string) => {
    if (!organizationId || organizationId.includes("..") || organizationId.includes("/")) {
      throw createHttpError(400, "유효하지 않은 조직 ID입니다.");
    }
    if (user?.role !== "admin") {
      const canManage = await storage.canOperatorManageOrganization(user.id, organizationId);
      if (!canManage) {
        throw createHttpError(403, "위임받은 조직만 설정할 수 있습니다.");
      }
    }
    const org = await storage.getOrganization(organizationId);
    if (!org) {
      throw createHttpError(404, "조직을 찾을 수 없습니다.");
    }
    return org;
  };

  const assertCompanyScope = async (user: any, companyId: string) => {
    if (!companyId || companyId.includes("..") || companyId.includes("/")) {
      throw createHttpError(400, "유효하지 않은 회사 ID입니다.");
    }
    if (user?.role !== "admin") {
      const canManage = await storage.canOperatorManageCompany(user.id, companyId);
      if (!canManage) {
        throw createHttpError(403, "위임받은 회사만 설정할 수 있습니다.");
      }
    }
    const company = await storage.getCompany(companyId);
    if (!company) {
      throw createHttpError(404, "회사를 찾을 수 없습니다.");
    }
    return company;
  };

  router.get(
    "/api/admin/persona-image-companies",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (req: any, res) => {
      if (req.user?.role === "admin") {
        res.json(await storage.getAllCompanies());
        return;
      }
      const assignments = await storage.getOperatorAssignmentsByUser(req.user.id);
      const companyIds = Array.from(new Set(
        assignments
          .filter((assignment) => assignment.companyId && !assignment.organizationId)
          .map((assignment) => assignment.companyId as string),
      ));
      const companies = await Promise.all(companyIds.map((id) => storage.getCompany(id)));
      res.json(companies.filter(Boolean));
    }),
  );

  router.get(
    "/api/admin/persona-image-templates",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (_req, res) => {
      res.json({
        templates: BUILTIN_PERSONA_IMAGE_TEMPLATES,
        englishDiversityPresets: ENGLISH_DIVERSITY_PRESETS,
      });
    }),
  );

  router.get(
    "/api/admin/organizations/:organizationId/persona-image-settings",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (req: any, res) => {
      const { organizationId } = req.params;
      await assertOrganizationScope(req.user, organizationId);
      const existing = await storage.getOrganizationPersonaImageSettings(organizationId);
      res.json(
        existing ?? {
          id: null,
          organizationId,
          defaultTemplateKey: null,
          languageTemplateMap: {},
          personaOverrides: {},
          updatedBy: null,
          createdAt: null,
          updatedAt: null,
        },
      );
    }),
  );

  router.put(
    "/api/admin/organizations/:organizationId/persona-image-settings",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (req: any, res) => {
      const { organizationId } = req.params;
      await assertOrganizationScope(req.user, organizationId);

      const parsed = organizationPersonaImageSettingsInputSchema.safeParse(req.body);
      if (!parsed.success) {
        throw createHttpError(400, `유효하지 않은 이미지 템플릿 설정입니다: ${parsed.error.message}`);
      }

      const saved = await storage.upsertOrganizationPersonaImageSettings(organizationId, {
        defaultTemplateKey: parsed.data.defaultTemplateKey ?? null,
        languageTemplateMap: parsed.data.languageTemplateMap ?? {},
        personaOverrides: parsed.data.personaOverrides ?? {},
        updatedBy: req.user?.id ?? null,
      });

      res.json(saved);
    }),
  );

  router.delete(
    "/api/admin/organizations/:organizationId/persona-image-settings",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (req: any, res) => {
      const { organizationId } = req.params;
      await assertOrganizationScope(req.user, organizationId);
      await storage.deleteOrganizationPersonaImageSettings(organizationId);
      res.json({ success: true });
    }),
  );

  router.get(
    "/api/admin/companies/:companyId/persona-image-settings",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (req: any, res) => {
      const { companyId } = req.params;
      await assertCompanyScope(req.user, companyId);
      const existing = await storage.getCompanyPersonaImageSettings(companyId);
      res.json(
        existing ?? {
          id: null,
          companyId,
          defaultTemplateKey: null,
          languageTemplateMap: {},
          personaOverrides: {},
          updatedBy: null,
          createdAt: null,
          updatedAt: null,
        },
      );
    }),
  );

  router.put(
    "/api/admin/companies/:companyId/persona-image-settings",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (req: any, res) => {
      const { companyId } = req.params;
      await assertCompanyScope(req.user, companyId);
      const parsed = organizationPersonaImageSettingsInputSchema.safeParse(req.body);
      if (!parsed.success) {
        throw createHttpError(400, `유효하지 않은 페르소나 템플릿 설정입니다: ${parsed.error.message}`);
      }
      const saved = await storage.upsertCompanyPersonaImageSettings(companyId, {
        defaultTemplateKey: parsed.data.defaultTemplateKey ?? null,
        languageTemplateMap: parsed.data.languageTemplateMap ?? {},
        personaOverrides: parsed.data.personaOverrides ?? {},
        updatedBy: req.user?.id ?? null,
      });
      res.json(saved);
    }),
  );

  router.delete(
    "/api/admin/companies/:companyId/persona-image-settings",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (req: any, res) => {
      const { companyId } = req.params;
      await assertCompanyScope(req.user, companyId);
      await storage.deleteCompanyPersonaImageSettings(companyId);
      res.json({ success: true });
    }),
  );

  router.post(
    "/api/admin/organizations/:organizationId/persona-image-settings/upload",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (req: any, res) => {
      const { organizationId } = req.params;
      await assertOrganizationScope(req.user, organizationId);

      const parsed = uploadOrgPersonaImageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw createHttpError(400, `유효하지 않은 업로드 요청입니다: ${parsed.error.message}`);
      }

      const { personaId, gender, emotion, imageData } = parsed.data;
      if (!PERSONA_EMOTION_KO_KEYS.includes(emotion) && !PERSONA_EMOTION_EN_KEYS.includes(emotion)) {
        throw createHttpError(400, "지원하지 않는 감정 표정 키입니다.");
      }

      const { imagePath, thumbnailPath } = await mediaStorage.saveOrganizationPersonaImage(
        imageData,
        organizationId,
        personaId,
        emotion,
        gender,
      );

      res.json({
        success: true,
        storagePath: imagePath,
        thumbnailPath,
      });
    }),
  );

  router.post(
    "/api/admin/companies/:companyId/persona-image-settings/upload",
    isAuthenticated,
    isOperatorOrAdmin,
    asyncHandler(async (req: any, res) => {
      const { companyId } = req.params;
      await assertCompanyScope(req.user, companyId);
      const parsed = uploadOrgPersonaImageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw createHttpError(400, "유효하지 않은 업로드 요청입니다.");
      }
      const { personaId, gender, emotion, imageData } = parsed.data;
      if (!PERSONA_EMOTION_KO_KEYS.includes(emotion) && !PERSONA_EMOTION_EN_KEYS.includes(emotion)) {
        throw createHttpError(400, "지원하지 않는 감정 표정 키입니다.");
      }
      const { imagePath, thumbnailPath } = await mediaStorage.saveCompanyPersonaImage(
        imageData,
        companyId,
        personaId,
        emotion,
        gender,
      );
      res.json({ success: true, storagePath: imagePath, thumbnailPath });
    }),
  );

  return router;
}
