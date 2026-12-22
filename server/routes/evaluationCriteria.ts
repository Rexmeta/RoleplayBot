import { Router } from "express";
import { storage } from "../storage";
import { isOperatorOrAdmin, isSystemAdmin } from "../middleware/authMiddleware";
import { asyncHandler, createHttpError } from "./routerHelpers";
import { validateEvaluationCriteriaSet, validateEvaluationDimension, calculateRubricQualityScore } from "../services/evaluationEngine";
import { getRubricTemplates } from "../data/localizedRubricTemplates";
import { detectContentLocale, mergeTranslatedRubric, toContentLocale, type ContentLocale } from "../../shared/contentLocale";
import { DEFAULT_EVALUATION_DIMENSIONS, RUBRIC_LEVEL_LABELS } from "../../shared/defaultEvaluationDimensions";
import {
  DIFFICULTY_CATEGORY, difficultySettingKey, getDefaultDifficultySettings, invalidateDifficultyCache,
  refreshDifficultySettings, resolveDifficultySettings,
} from "../services/conversationDifficultyPolicy";
import { generateFeedback, getAIServiceForFeature, getModelForFeature } from "../services/aiServiceFactory";
import { trackUsage } from "../services/aiUsageTracker";
import { checkTokenQuota } from "../middleware/tokenQuotaMiddleware";

const creationPlaceholderDimensions = (language: ContentLocale) =>
  DEFAULT_EVALUATION_DIMENSIONS[language].slice(0, 3).map(({ key, name, description, weight }) =>
    ({ key, name, description, weight, minScore: 1, maxScore: 10 }));

const OUTPUT_LANGUAGE: Record<ContentLocale, string> = { ko: 'Korean', en: 'English', ja: 'Japanese', zh: 'Simplified Chinese' };

async function refreshAfterDifficultyWrite(): Promise<void> {
  invalidateDifficultyCache();
  await refreshDifficultySettings();
}

function classifyTranslationError(error: unknown): { isFatal: boolean; userMessage: string } {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  if (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('insufficient_quota') ||
    msg.includes('credit')
  ) {
    return { isFatal: true, userMessage: 'AI API 할당량이 소진되었습니다. 잠시 후 다시 시도하거나 API 크레딧을 충전하세요.' };
  }
  if (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('unauthenticated') ||
    msg.includes('invalid api key') ||
    msg.includes('api_key') ||
    msg.includes('authentication') ||
    msg.includes('permission denied')
  ) {
    return { isFatal: true, userMessage: 'AI API 인증에 실패했습니다. 시스템 어드민에서 API 키 설정을 확인하세요.' };
  }
  return { isFatal: false, userMessage: (error instanceof Error ? error.message : String(error)) };
}

export async function createForkOfApprovedSet(
  existingId: string,
  userId: string | null,
  ownerOperatorId?: string | null,
): Promise<{ forkId: string; forkSet: any; dimKeyToForkId: Map<string, string> }> {
  const existing = await storage.getEvaluationCriteriaSet(existingId);
  if (!existing) throw createHttpError(404, "Evaluation criteria set not found");

  const rootId = existing.parentSetId || existingId;
  const allVersions = await storage.getEvaluationCriteriaSetVersionHistory(rootId);
  const maxVersion = allVersions.reduce((m: number, v: any) => Math.max(m, v.version ?? 1), 1);

  const forkSet = await storage.createEvaluationCriteriaSet({
    name: existing.name,
    description: existing.description,
    isDefault: false,
    isActive: existing.isActive,
    categoryId: existing.categoryId,
    createdBy: userId,
    ownerOperatorId: ownerOperatorId !== undefined ? ownerOperatorId : null,
    status: 'draft',
    version: maxVersion + 1,
    parentSetId: rootId,
  });

  const existingDimensions = await storage.getEvaluationDimensionsByCriteriaSet(existingId);
  const dimKeyToForkId = new Map<string, string>();
  for (const dim of existingDimensions) {
    const newDim = await storage.createEvaluationDimension({
      criteriaSetId: forkSet.id,
      key: dim.key,
      name: dim.name,
      description: dim.description,
      weight: dim.weight,
      minScore: dim.minScore,
      maxScore: dim.maxScore,
      icon: dim.icon,
      color: dim.color,
      displayOrder: dim.displayOrder,
      scoringRubric: dim.scoringRubric,
      evaluationPrompt: dim.evaluationPrompt,
      isActive: dim.isActive,
      dimensionType: dim.dimensionType,
    });
    dimKeyToForkId.set(dim.key, newDim.id);
  }
  return { forkId: forkSet.id, forkSet, dimKeyToForkId };
}

/**
 * Returns true if an operator user has access to a rubric set based on current scope:
 * 1. The rubric's categoryId matches their assignedCategoryId (category-scoped operators)
 * 2. The rubric's category belongs to their assignedOrganizationId (org-scoped operators)
 *
 * Ownership (ownerOperatorId / createdBy) is NOT a standalone grant — scope is authoritative.
 * This prevents operators from retaining access to rubrics after scope reassignment.
 */
async function operatorCanAccessSet(set: any, user: any): Promise<boolean> {
  if (!user || user.role !== 'operator' || !set) return false;
  if (user.assignedCategoryId) {
    // Category-scoped operator: rubric must belong to their exact assigned category
    return set.categoryId === user.assignedCategoryId;
  }
  if (user.assignedOrganizationId) {
    // Org-scoped operator: rubric's category must belong to their org
    if (!set.categoryId) return false; // global rubrics are not accessible to org-scoped operators
    try {
      const category = await storage.getCategory(set.categoryId);
      return !!(category && category.organizationId === user.assignedOrganizationId);
    } catch { return false; }
  }
  return false;
}

/**
 * Throws 403 if the authenticated user is an operator who does not own the rubric set.
 * Admins always pass. Pass `set` as the fetched EvaluationCriteriaSet object.
 */
async function assertOperatorRubricAccess(set: any, user: any): Promise<void> {
  if (!user || user.role !== 'operator') return; // admin (or other roles) — allow
  if (!set) throw createHttpError(404, "Evaluation criteria set not found");
  const allowed = await operatorCanAccessSet(set, user);
  if (!allowed) {
    throw createHttpError(403, "이 루브릭에 접근할 권한이 없습니다.");
  }
}

export default function createEvaluationCriteriaRouter(isAuthenticated: any) {
  const router = Router();
  // 첫 대화부터 저장된 난이도 지침이 적용되도록 미리 읽어 둔다.
  void refreshDifficultySettings();

  // ── 루브릭 템플릿 목록 조회 ──
  router.get("/api/admin/evaluation-criteria/templates", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const templates = getRubricTemplates(toContentLocale(req.query.lang) ?? 'ko').map(t => ({
      id: t.id,
      name: t.name,
      description: t.description,
      scenarioType: t.scenarioType,
      dimensionCount: t.dimensions.length,
      dimensions: t.dimensions.map(d => ({
        key: d.key,
        name: d.name,
        description: d.description,
        weight: d.weight,
        dimensionType: d.dimensionType,
      })),
    }));
    res.json(templates);
  }));

  // ── 템플릿으로 루브릭 생성 ──
  router.post("/api/admin/evaluation-criteria/from-template", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { templateId, name, description, categoryId, language } = req.body;
    const locale = toContentLocale(language) ?? 'ko';
    const user = req.user as any;

    if (!templateId) throw createHttpError(400, "templateId is required");

    const template = getRubricTemplates(locale).find(t => t.id === templateId);
    if (!template) throw createHttpError(404, `Template "${templateId}" not found`);

    // Operators scope check
    if (user?.role === 'operator') {
      const requestedCategoryId = categoryId || null;
      if (user.assignedCategoryId) {
        if (!requestedCategoryId || requestedCategoryId !== user.assignedCategoryId) {
          throw createHttpError(403, "운영자는 담당 카테고리에 속한 루브릭만 생성할 수 있습니다.");
        }
      } else if (user.assignedOrganizationId) {
        if (!requestedCategoryId) throw createHttpError(403, "운영자는 카테고리를 반드시 지정해야 합니다.");
        const cat = await storage.getCategory(requestedCategoryId);
        if (!cat) throw createHttpError(400, "지정한 카테고리를 찾을 수 없습니다.");
        if (cat.organizationId !== user.assignedOrganizationId) {
          throw createHttpError(403, "운영자는 담당 조직에 속한 카테고리에만 루브릭을 생성할 수 있습니다.");
        }
      }
    }

    const setName = name?.trim() || `${template.name} (${{ ko: '복사본', en: 'copy', ja: 'コピー', zh: '副本' }[locale]})`;
    const criteriaSet = await storage.createEvaluationCriteriaSet({
      name: setName,
      description: description || template.description,
      isDefault: false,
      isActive: true,
      categoryId: categoryId || null,
      createdBy: user?.id || null,
      ownerOperatorId: user?.role === 'operator' ? (user?.id || null) : null,
      status: 'draft',
    });

    const createdDimensions = [];
    for (let i = 0; i < template.dimensions.length; i++) {
      const dim = template.dimensions[i];
      const dimension = await storage.createEvaluationDimension({
        criteriaSetId: criteriaSet.id,
        key: dim.key,
        name: dim.name,
        description: dim.description,
        weight: dim.weight,
        minScore: dim.minScore,
        maxScore: dim.maxScore,
        icon: dim.icon,
        color: dim.color,
        displayOrder: i,
        scoringRubric: dim.scoringRubric,
        evaluationPrompt: dim.evaluationPrompt,
        isActive: true,
        dimensionType: dim.dimensionType,
      });
      createdDimensions.push(dimension);
    }

    res.status(201).json({ ...criteriaSet, dimensions: createdDimensions, fromTemplate: templateId });
  }));

  router.get("/api/admin/evaluation-criteria", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const lang = req.query.lang as string | undefined;
    const user = req.user as any;
    let criteriaSets = await storage.getAllEvaluationCriteriaSets();

    // Operators only see rubrics within their scope (category, org, or company)
    if (user?.role === 'operator') {
      const filtered: typeof criteriaSets = [];
      for (const set of criteriaSets) {
        if (await operatorCanAccessSet(set, user)) filtered.push(set);
      }
      criteriaSets = filtered;
    }

    if (lang) {
      const translatedSets = await Promise.all(criteriaSets.map(async (set) => {
        if (detectContentLocale(set.name, set.description) === lang) return set;
        const translation = await storage.getEvaluationCriteriaSetTranslation(set.id, lang);
        if (translation) {
          return {
            ...set,
            name: translation.name || set.name,
            description: translation.description || set.description,
            original: { name: set.name, description: set.description },
          };
        }
        return set;
      }));
      return res.json(translatedSets);
    }

    res.json(criteriaSets);
  }));

  router.get("/api/admin/evaluation-criteria/active", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const user = req.user as any;
    let criteriaSets = await storage.getActiveEvaluationCriteriaSets();

    // Operators only see active rubrics within their scope
    if (user?.role === 'operator') {
      const filtered: typeof criteriaSets = [];
      for (const set of criteriaSets) {
        if (await operatorCanAccessSet(set, user)) filtered.push(set);
      }
      criteriaSets = filtered;
    }

    res.json(criteriaSets);
  }));

  router.get("/api/admin/evaluation-criteria/:id", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const lang = req.query.lang as string | undefined;
    const criteriaSetWithDimensions = await storage.getEvaluationCriteriaSetWithDimensions(id);

    if (!criteriaSetWithDimensions) {
      throw createHttpError(404, "Evaluation criteria set not found");
    }
    await assertOperatorRubricAccess(criteriaSetWithDimensions, req.user);

    if (lang) {
      const baseIsRequested = (item: { name: string; description?: string | null }) =>
        detectContentLocale(item.name, item.description) === lang;
      const setTranslation = baseIsRequested(criteriaSetWithDimensions)
        ? undefined
        : await storage.getEvaluationCriteriaSetTranslation(id, lang);

      const translatedDimensions = await Promise.all(
        (criteriaSetWithDimensions.dimensions || []).map(async (dim: any) => {
          if (baseIsRequested(dim)) return dim;
          const dimTranslation = await storage.getEvaluationDimensionTranslation(dim.id, lang);
          if (dimTranslation) {
            return {
              ...dim,
              name: dimTranslation.name || dim.name,
              description: dimTranslation.description || dim.description,
              scoringRubric: mergeTranslatedRubric<any>(dim.scoringRubric, dimTranslation.scoringRubric as any),
              original: { name: dim.name, description: dim.description, scoringRubric: dim.scoringRubric },
            };
          }
          return dim;
        })
      );

      return res.json({
        ...criteriaSetWithDimensions,
        name: setTranslation?.name || criteriaSetWithDimensions.name,
        description: setTranslation?.description || criteriaSetWithDimensions.description,
        dimensions: translatedDimensions,
        ...(setTranslation ? { original: { name: criteriaSetWithDimensions.name, description: criteriaSetWithDimensions.description } } : {}),
      });
    }

    res.json(criteriaSetWithDimensions);
  }));

  router.get("/api/evaluation-criteria", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user as any;
    let criteriaSets = await storage.getAllEvaluationCriteriaSets();

    // Operators only see rubrics within their assigned scope
    if (user?.role === 'operator') {
      const filtered: typeof criteriaSets = [];
      for (const set of criteriaSets) {
        if (await operatorCanAccessSet(set, user)) filtered.push(set);
      }
      criteriaSets = filtered;
    }

    const sanitized = criteriaSets.map((set: any) => ({
      ...set,
      dimensions: set.dimensions?.map(({ evaluationPrompt, ...dim }: any) => dim),
    }));
    res.json(sanitized);
  }));

  router.get("/api/evaluation-criteria/active", isAuthenticated, asyncHandler(async (req: any, res) => {
    const { categoryId } = req.query;
    const user = req.user as any;

    // Operators requesting the active rubric for a category outside their scope get 403
    if (user?.role === 'operator' && categoryId) {
      const requestedCatId = categoryId as string;
      const allowed =
        (user.assignedCategoryId && requestedCatId === user.assignedCategoryId) ||
        (!user.assignedCategoryId && user.assignedOrganizationId &&
          await (async () => {
            try {
              const cat = await storage.getCategory(requestedCatId);
              return cat && cat.organizationId === user.assignedOrganizationId;
            } catch { return false; }
          })());
      if (!allowed) throw createHttpError(403, "이 카테고리의 루브릭에 접근할 권한이 없습니다.");
    }

    const criteriaSet = await storage.getActiveEvaluationCriteriaSetWithDimensions(categoryId as string | undefined);

    if (!criteriaSet) {
      throw createHttpError(404, "No active evaluation criteria set found");
    }

    // Operators verify the returned set is within their scope
    if (user?.role === 'operator') {
      const allowed = await operatorCanAccessSet(criteriaSet, user);
      if (!allowed) throw createHttpError(403, "이 루브릭에 접근할 권한이 없습니다.");
    }

    const sanitized = {
      ...criteriaSet,
      dimensions: (criteriaSet as any).dimensions?.map(({ evaluationPrompt, ...dim }: any) => dim),
    };
    res.json(sanitized);
  }));

  router.post("/api/admin/evaluation-criteria", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const user = req.user;
    const { name, description, isDefault, isActive, categoryId, dimensions, autoTranslate, language } = req.body;

    if (!name || name.trim() === "") {
      throw createHttpError(400, "Name is required");
    }

    // If no dimensions are supplied, auto-seed 3 default placeholders so the set is
    // immediately usable without blocking the operator with a validation error.
    const resolvedDimensions = Array.isArray(dimensions) && dimensions.length > 0
      ? dimensions
      : creationPlaceholderDimensions(toContentLocale(language) ?? 'ko');

    if (isDefault) {
      throw createHttpError(400, "새로 생성된 루브릭은 초안(draft) 상태이므로 기본값으로 설정할 수 없습니다. 루브릭을 승인한 후 기본값으로 지정하세요.");
    }

    // Operators can only create rubrics within their assigned scope
    if (user?.role === 'operator') {
      const requestedCategoryId = categoryId || null;
      if (user.assignedCategoryId) {
        // Category-scoped operator: must specify their exact assigned category (null not allowed)
        if (!requestedCategoryId || requestedCategoryId !== user.assignedCategoryId) {
          throw createHttpError(403, "운영자는 담당 카테고리에 속한 루브릭만 생성할 수 있습니다.");
        }
      } else if (user.assignedOrganizationId) {
        // Org-scoped operator: must specify a category that belongs to their org (null not allowed)
        if (!requestedCategoryId) {
          throw createHttpError(403, "운영자는 카테고리를 반드시 지정해야 합니다.");
        }
        const cat = await storage.getCategory(requestedCategoryId);
        if (!cat) throw createHttpError(400, "지정한 카테고리를 찾을 수 없습니다.");
        if (cat.organizationId !== user.assignedOrganizationId) {
          throw createHttpError(403, "운영자는 담당 조직에 속한 카테고리에만 루브릭을 생성할 수 있습니다.");
        }
      }
    }

    const criteriaSet = await storage.createEvaluationCriteriaSet({
      name: name.trim(),
      description: description || null,
      isDefault: false,
      isActive: isActive !== false,
      categoryId: categoryId || null,
      createdBy: user?.id || null,
      ownerOperatorId: user?.role === 'operator' ? (user?.id || null) : null,
    });

    const createdDimensions = [];
    for (let i = 0; i < resolvedDimensions.length; i++) {
      const dim = resolvedDimensions[i];
      const dimension = await storage.createEvaluationDimension({
        criteriaSetId: criteriaSet.id,
        key: dim.key,
        name: dim.name,
        description: (dim as any).description || null,
        weight: dim.weight || 20,
        minScore: dim.minScore ?? 1,
        maxScore: dim.maxScore ?? 10,
        icon: (dim as any).icon || '📊',
        color: (dim as any).color || '#6366f1',
        displayOrder: (dim as any).displayOrder ?? i,
        scoringRubric: (dim as any).scoringRubric || null,
        evaluationPrompt: (dim as any).evaluationPrompt || null,
        isActive: (dim as any).isActive !== false,
      });
      createdDimensions.push(dimension);
    }

    if (autoTranslate) {
      const sourceLocale = detectContentLocale(criteriaSet.name, criteriaSet.description);
      const createdDimensionsFinal = createdDimensions;

      const languages = await storage.getActiveSupportedLanguages();
      const targetLocales = languages.filter(l => l.code !== sourceLocale).map(l => l.code);

      const languageNames: Record<string, string> = {
        'ko': 'Korean (한국어)',
        'en': 'English',
        'ja': 'Japanese (日本語)',
        'zh': 'Chinese Simplified (简体中文)',
      };

      await storage.upsertEvaluationCriteriaSetTranslation({
        criteriaSetId: criteriaSet.id,
        locale: sourceLocale,
        sourceLocale: sourceLocale,
        isOriginal: true,
        name: criteriaSet.name,
        description: criteriaSet.description || null,
        isMachineTranslated: false,
        isReviewed: true,
      });

      for (const dim of createdDimensionsFinal) {
        await storage.upsertEvaluationDimensionTranslation({
          dimensionId: dim.id,
          locale: sourceLocale,
          sourceLocale: sourceLocale,
          isOriginal: true,
          name: dim.name,
          description: dim.description || null,
          scoringRubric: dim.scoringRubric || null,
          isMachineTranslated: false,
          isReviewed: true,
        });
      }

      (async () => {
        try {
          const aiService = await getAIServiceForFeature('translation');
          for (const targetLocale of targetLocales) {
            try {
              const setPrompt = `Translate the following ${languageNames[sourceLocale] || sourceLocale} evaluation criteria set into ${languageNames[targetLocale] || targetLocale}. 
This is for a workplace communication training system. Maintain professional tone.
Return ONLY valid JSON.

Source:
Name: ${criteriaSet.name}
Description: ${criteriaSet.description || ''}

Return JSON: {"name": "translated name", "description": "translated description"}`;

              const setResponse = await aiService.generateText(setPrompt);
              const setJsonMatch = setResponse.match(/\{[\s\S]*\}/);
              if (setJsonMatch) {
                const setTranslation = JSON.parse(setJsonMatch[0]);
                await storage.upsertEvaluationCriteriaSetTranslation({
                  criteriaSetId: criteriaSet.id,
                  locale: targetLocale,
                  sourceLocale: sourceLocale,
                  isOriginal: false,
                  name: setTranslation.name,
                  description: setTranslation.description,
                  isMachineTranslated: true,
                  isReviewed: false,
                });
              }

              for (const dim of createdDimensionsFinal) {
                const rubricText = dim.scoringRubric?.map((r: any) =>
                  `Score ${r.score} (${r.label}): ${r.description}${r.behaviorAnchor ? `\n  behaviorAnchor: ${r.behaviorAnchor}` : ''}`
                ).join('\n') || '';

                const dimPrompt = `Translate the following ${languageNames[sourceLocale] || sourceLocale} evaluation dimension into ${languageNames[targetLocale] || targetLocale}. 
This is for a workplace communication training system. Maintain professional tone.
Return ONLY valid JSON.

Source:
Name: ${dim.name}
Description: ${dim.description || ''}
Scoring Rubric:
${rubricText}

Return JSON: {
  "name": "translated name",
  "description": "translated description",
  "scoringRubric": [{"score": 1, "label": "label", "description": "description", "behaviorAnchor": "translated anchor if the source has one"}, ...]
}`;

                const dimResponse = await aiService.generateText(dimPrompt);
                const dimJsonMatch = dimResponse.match(/\{[\s\S]*\}/);
                if (dimJsonMatch) {
                  const dimTranslation = JSON.parse(dimJsonMatch[0]);
                  await storage.upsertEvaluationDimensionTranslation({
                    dimensionId: dim.id,
                    locale: targetLocale,
                    sourceLocale: sourceLocale,
                    isOriginal: false,
                    name: dimTranslation.name,
                    description: dimTranslation.description,
                    scoringRubric: dimTranslation.scoringRubric,
                    isMachineTranslated: true,
                    isReviewed: false,
                  });
                }
              }
            } catch (e) {
              console.error(`Failed to auto-translate criteria set ${criteriaSet.id} to ${targetLocale}:`, e);
              if (classifyTranslationError(e).isFatal) break;
            }
          }
          console.log(`✅ Auto-translation completed for criteria set: ${criteriaSet.name}`);
        } catch (e) {
          console.error(`Failed to get AI service for translation:`, e);
        }
      })();
    }

    res.json({ ...criteriaSet, dimensions: createdDimensions });
  }));

  // POLICY: This endpoint updates set-level metadata only (name, description, isDefault,
  // isActive, categoryId). It intentionally does NOT run validateEvaluationCriteriaSet()
  // because changing metadata cannot alter dimension count, weight sum, or rubric state.
  // All dimension-level invariants are enforced at the dimension create/update/delete
  // endpoints, which re-validate the full post-change set before every persist.
  router.put("/api/admin/evaluation-criteria/:id", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { name, description, isDefault, isActive, categoryId } = req.body;

    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) {
      throw createHttpError(404, "Evaluation criteria set not found");
    }
    const reqUser = (req as any).user;
    await assertOperatorRubricAccess(existing, reqUser);

    // Operators cannot reassign a rubric to a category/org outside their scope (null not allowed)
    if (reqUser?.role === 'operator' && categoryId !== undefined && categoryId !== existing.categoryId) {
      const newCatId = categoryId || null;
      if (reqUser.assignedCategoryId) {
        // Must stay in their assigned category; null-category is not permitted
        if (!newCatId || newCatId !== reqUser.assignedCategoryId) {
          throw createHttpError(403, "운영자는 담당 카테고리 외 카테고리로 루브릭을 이전할 수 없습니다.");
        }
      } else if (reqUser.assignedOrganizationId) {
        // Must stay in a category belonging to their org; null-category is not permitted
        if (!newCatId) {
          throw createHttpError(403, "운영자는 카테고리를 반드시 지정해야 합니다.");
        }
        const cat = await storage.getCategory(newCatId);
        if (!cat) throw createHttpError(400, "지정한 카테고리를 찾을 수 없습니다.");
        if (cat.organizationId !== reqUser.assignedOrganizationId) {
          throw createHttpError(403, "운영자는 담당 조직에 속한 카테고리로만 루브릭을 이전할 수 있습니다.");
        }
      }
    }

    if (existing.status === 'archived' && (name !== undefined || description !== undefined)) {
      throw createHttpError(409, "보관된 루브릭은 수정할 수 없습니다.");
    }

    const mutableFieldChanged = (
      name !== undefined ||
      description !== undefined ||
      (categoryId !== undefined && categoryId !== existing.categoryId) ||
      (isActive !== undefined && isActive !== existing.isActive)
    );

    if (existing.status === 'approved' && mutableFieldChanged) {
      const operatorId = reqUser?.role === 'operator' ? (reqUser?.id ?? null) : null;
      const { forkId, forkSet } = await createForkOfApprovedSet(id, reqUser?.id ?? null, operatorId);
      const updatedFork = await storage.updateEvaluationCriteriaSet(forkId, {
        name: name?.trim(),
        description: description !== undefined ? description : undefined,
        isActive: isActive !== undefined ? isActive : undefined,
        categoryId: categoryId !== undefined ? categoryId : undefined,
      });
      return res.status(201).json({ autoForked: true, forkId, ...updatedFork, version: forkSet.version });
    }

    if (isDefault && !existing.isDefault) {
      if (existing.status && existing.status !== 'approved') {
        throw createHttpError(400, "승인된 루브릭만 기본값으로 설정할 수 있습니다.");
      }
      const existingDefault = await storage.getDefaultEvaluationCriteriaSet();
      if (existingDefault && existingDefault.id !== id) {
        await storage.updateEvaluationCriteriaSet(existingDefault.id, { isDefault: false });
      }
    }

    const updated = await storage.updateEvaluationCriteriaSet(id, {
      name: name?.trim(),
      description: description !== undefined ? description : undefined,
      isDefault: isDefault !== undefined ? isDefault : undefined,
      isActive: isActive !== undefined ? isActive : undefined,
      categoryId: categoryId !== undefined ? categoryId : undefined,
    });

    res.json(updated);
  }));

  router.delete("/api/admin/evaluation-criteria/:id", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;

    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) {
      throw createHttpError(404, "Evaluation criteria set not found");
    }
    await assertOperatorRubricAccess(existing, (req as any).user);

    await storage.deleteEvaluationCriteriaSet(id);
    res.json({ success: true });
  }));

  /**
   * Transfer (reassign) the ownerOperatorId of a rubric set.
   * - Admins can transfer any rubric to any operator (or clear ownership by passing null).
   * - Operators can transfer only rubrics they currently own to another operator in their scope.
   */
  router.patch("/api/admin/evaluation-criteria/:id/transfer-owner", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { ownerOperatorId } = req.body;
    const reqUser = (req as any).user;

    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");

    if (reqUser.role === 'operator') {
      // Enforce scope access first (consistent with the rest of the file's scope-authoritative model)
      await assertOperatorRubricAccess(existing, reqUser);
      // Additionally, operators may only transfer rubrics they currently own
      if (existing.ownerOperatorId !== reqUser.id) {
        throw createHttpError(403, "자신이 소유한 루브릭만 이관할 수 있습니다.");
      }
      // Target must still be within the operator's scope
      if (ownerOperatorId) {
        const targetUser = await storage.getUser(ownerOperatorId);
        if (!targetUser || targetUser.role !== 'operator') {
          throw createHttpError(400, "지정한 사용자는 운영자가 아닙니다.");
        }
        // Verify the target operator shares scope with the rubric
        const targetAllowed = await operatorCanAccessSet(existing, targetUser);
        if (!targetAllowed) {
          throw createHttpError(403, "대상 운영자는 이 루브릭의 범위(카테고리/조직)에 속하지 않습니다.");
        }
      }
    } else {
      // Admin path: validate target if provided
      if (ownerOperatorId) {
        const targetUser = await storage.getUser(ownerOperatorId);
        if (!targetUser || targetUser.role !== 'operator') {
          throw createHttpError(400, "지정한 사용자는 운영자가 아닙니다.");
        }
      }
    }

    const updated = await storage.updateEvaluationCriteriaSet(id, {
      ownerOperatorId: ownerOperatorId || null,
    });
    res.json(updated);
  }));

  /**
   * List all active operators — used by admin to populate the ownership-transfer dropdown.
   */
  router.get("/api/admin/operators", isAuthenticated, isSystemAdmin, asyncHandler(async (req, res) => {
    const allUsers = await storage.getAllUsers();
    const operators = allUsers
      .filter((u: any) => u.role === 'operator' && u.isActive !== false)
      .map((u: any) => ({ id: u.id, name: u.name, email: u.email }));
    res.json(operators);
  }));

  router.post("/api/admin/evaluation-criteria/:id/set-default", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;

    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) {
      throw createHttpError(404, "Evaluation criteria set not found");
    }
    await assertOperatorRubricAccess(existing, (req as any).user);

    if (existing.status && existing.status !== 'approved') {
      throw createHttpError(400, "승인된 루브릭만 기본값으로 설정할 수 있습니다. 먼저 검토 요청 → 승인 절차를 진행하세요.");
    }

    await storage.setDefaultEvaluationCriteriaSet(id);
    res.json({ success: true });
  }));

  router.post("/api/admin/evaluation-criteria/:id/request-review", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, req.user);
    if (existing.status === 'approved') throw createHttpError(400, "이미 승인된 기준은 검토 요청할 수 없습니다");
    if (existing.status === 'archived') throw createHttpError(400, "보관된 기준은 검토 요청할 수 없습니다");

    // Final gate: enforce 100% weight sum before allowing review request.
    // Individual add/edit/delete operations deliberately skip this check.
    const dimensions = await storage.getEvaluationDimensionsByCriteriaSet(id);
    const weightValidation = validateEvaluationCriteriaSet(dimensions);
    if (!weightValidation.valid) {
      throw createHttpError(400, `검토 요청 전 유효성 검사 실패:\n${weightValidation.errors.join('\n')}`);
    }

    const updated = await storage.updateEvaluationCriteriaSetStatus(id, 'review');
    res.json(updated);
  }));

  router.post("/api/admin/evaluation-criteria/:id/approve", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const user = req.user as any;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    if (existing.status !== 'review') throw createHttpError(400, "검토(review) 상태인 기준만 승인할 수 있습니다. 먼저 '검토 요청'을 진행하세요.");

    // Quality gate: block approval if quality score < 80
    const dimensions = await storage.getEvaluationDimensionsByCriteriaSet(id);
    const qualityResult = calculateRubricQualityScore(dimensions);
    if (qualityResult.totalScore < 80) {
      throw createHttpError(400, `루브릭 품질 점수(${qualityResult.totalScore}점)가 승인 기준(80점)에 미달합니다. 권고 사항: ${qualityResult.recommendations.slice(0, 3).join(' / ')}`);
    }

    const updated = await storage.updateEvaluationCriteriaSetStatus(id, 'approved', user?.id);
    res.json(updated);
  }));

  router.post("/api/admin/evaluation-criteria/:id/reject", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    if (existing.status !== 'review') throw createHttpError(400, "검토 중인 기준만 반려할 수 있습니다");
    const updated = await storage.updateEvaluationCriteriaSetStatus(id, 'draft');
    res.json(updated);
  }));

  router.post("/api/admin/evaluation-criteria/:id/archive", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, req.user);
    if (existing.isDefault) throw createHttpError(400, "기본 기준으로 설정된 루브릭은 보관할 수 없습니다. 먼저 기본 설정을 해제하세요.");
    const updated = await storage.updateEvaluationCriteriaSetStatus(id, 'archived');
    res.json(updated);
  }));

  // ── 루브릭 품질 점수 조회 ──
  router.get("/api/admin/evaluation-criteria/:id/quality-score", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, req.user);
    const dimensions = await storage.getEvaluationDimensionsByCriteriaSet(id);
    const result = calculateRubricQualityScore(dimensions);
    res.json(result);
  }));

  // ── 드라이런(테스트) 평가 ──
  router.post("/api/admin/evaluation-criteria/:id/dry-run", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const { messages, scenarioContext, personaContext, language = 'ko' } = req.body;

    const existing = await storage.getEvaluationCriteriaSetWithDimensions(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, req.user);

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      throw createHttpError(400, "messages 배열이 필요합니다");
    }

    const scenario = scenarioContext || {
      title: '드라이런 테스트',
      context: { situation: '테스트 대화' },
      objectives: ['소통 능력 평가'],
    };

    const persona = personaContext || {
      id: 'dry-run-persona',
      name: '테스트 페르소나',
      role: '동료',
    };

    try {
      const feedback = await generateFeedback(
        scenario,
        messages,
        persona,
        undefined,
        existing,
        language as any,
      );
      res.json({ feedback, criteriaSetId: id, isDryRun: true });
    } catch (err: any) {
      throw createHttpError(500, `드라이런 평가 실패: ${err.message}`);
    }
  }));

  router.get("/api/admin/evaluation-criteria/:id/versions", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, (req as any).user);
    const rootId = existing.parentSetId || id;
    const versions = await storage.getEvaluationCriteriaSetVersionHistory(rootId);
    res.json(versions);
  }));

  router.post("/api/admin/evaluation-criteria/:id/fork-version", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const user = req.user as any;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, user);
    if (existing.status !== 'approved') throw createHttpError(400, "승인된 기준만 새 버전으로 분기할 수 있습니다");

    const rootId = existing.parentSetId || id;
    const allVersions = await storage.getEvaluationCriteriaSetVersionHistory(rootId);
    const maxVersion = allVersions.reduce((m, v) => Math.max(m, v.version || 1), 1);

    const newSet = await storage.createEvaluationCriteriaSet({
      name: existing.name,
      description: existing.description,
      isDefault: false,
      isActive: existing.isActive,
      categoryId: existing.categoryId,
      createdBy: user?.id || null,
      ownerOperatorId: user?.role === 'operator' ? (user?.id || null) : null,
      status: 'draft',
      version: maxVersion + 1,
      parentSetId: rootId,
    });

    const existingDimensions = await storage.getEvaluationDimensionsByCriteriaSet(id);
    const newDimensions = [];
    for (const dim of existingDimensions) {
      const newDim = await storage.createEvaluationDimension({
        criteriaSetId: newSet.id,
        key: dim.key,
        name: dim.name,
        description: dim.description,
        weight: dim.weight,
        minScore: dim.minScore,
        maxScore: dim.maxScore,
        icon: dim.icon,
        color: dim.color,
        displayOrder: dim.displayOrder,
        scoringRubric: dim.scoringRubric,
        evaluationPrompt: dim.evaluationPrompt,
        isActive: dim.isActive,
        dimensionType: dim.dimensionType,
      });
      newDimensions.push(newDim);
    }

    res.json({ ...newSet, dimensions: newDimensions });
  }));

  router.post("/api/admin/evaluation-criteria/:criteriaSetId/dimensions", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { criteriaSetId } = req.params;
    const { key, name, description, weight, minScore, maxScore, icon, color, displayOrder, scoringRubric, evaluationPrompt, isActive } = req.body;

    if (!key || !name) {
      throw createHttpError(400, "Key and name are required");
    }

    const criteriaSet = await storage.getEvaluationCriteriaSet(criteriaSetId);
    if (!criteriaSet) {
      throw createHttpError(404, "Evaluation criteria set not found");
    }
    await assertOperatorRubricAccess(criteriaSet, (req as any).user);

    if (criteriaSet.status === 'archived') {
      throw createHttpError(409, "보관된 루브릭에는 차원을 추가할 수 없습니다.");
    }

    const resolvedMinScore = minScore ?? 1;
    const resolvedMaxScore = maxScore ?? 10;
    const dimValidation = validateEvaluationDimension({
      key, name,
      minScore: resolvedMinScore,
      maxScore: resolvedMaxScore,
      scoringRubric: scoringRubric || null,
      evaluationPrompt: evaluationPrompt || null,
    });
    if (!dimValidation.valid) {
      throw createHttpError(400, `평가 차원 유효성 검사 실패:\n${dimValidation.errors.join('\n')}`);
    }

    const existingDimensions = await storage.getEvaluationDimensionsByCriteriaSet(criteriaSetId);

    const duplicateKey = existingDimensions.find((d: any) => d.key === key);
    if (duplicateKey) {
      throw createHttpError(400, `평가 차원 키 "${key}"가 이미 존재합니다. 다른 키를 사용하세요.`);
    }

    // Validate the full post-change set (count ≥ 3, rubric ≥ 5 per active dimension).
    // Weight-sum (100%) check is skipped here — deferred to request-review stage.
    const postAddDims = [
      ...existingDimensions,
      {
        key,
        name,
        weight: weight ?? 1,
        minScore: resolvedMinScore,
        maxScore: resolvedMaxScore,
        isActive: isActive !== false,
        scoringRubric: scoringRubric || null,
        evaluationPrompt: evaluationPrompt || null,
      },
    ];
    const postAddSetValidation = validateEvaluationCriteriaSet(postAddDims, { skipWeightValidation: true, skipMinDimensions: true });
    if (!postAddSetValidation.valid) {
      throw createHttpError(400, `세트 전체 유효성 검사 실패:\n${postAddSetValidation.errors.join('\n')}`);
    }

    if (criteriaSet.status === 'approved') {
      const _reqUser = (req as any).user;
      const _opId = _reqUser?.role === 'operator' ? (_reqUser?.id ?? null) : null;
      const { forkId, dimKeyToForkId } = await createForkOfApprovedSet(criteriaSetId, _reqUser?.id ?? null, _opId);
      const forkDimensions = await storage.getEvaluationDimensionsByCriteriaSet(forkId);
      const newDim = await storage.createEvaluationDimension({
        criteriaSetId: forkId,
        key,
        name,
        description: description || null,
        weight: weight || 1,
        minScore: resolvedMinScore,
        maxScore: resolvedMaxScore,
        icon: icon || null,
        color: color || null,
        displayOrder: displayOrder ?? forkDimensions.length,
        scoringRubric: scoringRubric || null,
        evaluationPrompt: evaluationPrompt || null,
        isActive: isActive !== false,
      });
      return res.status(201).json({ autoForked: true, forkId, dimension: newDim });
    }

    const dimension = await storage.createEvaluationDimension({
      criteriaSetId,
      key,
      name,
      description: description || null,
      weight: weight || 1,
      minScore: resolvedMinScore,
      maxScore: resolvedMaxScore,
      icon: icon || null,
      color: color || null,
      displayOrder: displayOrder ?? existingDimensions.length,
      scoringRubric: scoringRubric || null,
      evaluationPrompt: evaluationPrompt || null,
      isActive: isActive !== false,
    });

    res.json(dimension);
  }));

  router.put("/api/admin/evaluation-dimensions/:id", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;
    const updates = req.body;

    const existing = await storage.getEvaluationDimension(id);
    if (!existing) {
      throw createHttpError(404, "Evaluation dimension not found");
    }

    const parentSet = await storage.getEvaluationCriteriaSet(existing.criteriaSetId);
    await assertOperatorRubricAccess(parentSet, (req as any).user);
    if (parentSet?.status === 'archived') {
      throw createHttpError(409, "보관된 루브릭의 차원은 수정할 수 없습니다.");
    }
    if (parentSet?.status === 'approved') {
      throw createHttpError(409, "승인된 루브릭의 차원은 수정할 수 없습니다. 먼저 '새 버전 만들기'를 통해 초안 버전을 생성한 후 수정하세요.");
    }

    const resolvedKey = updates.key ?? existing.key;
    const dimValidation = validateEvaluationDimension({
      key: resolvedKey,
      name: updates.name ?? existing.name,
      minScore: updates.minScore ?? existing.minScore,
      maxScore: updates.maxScore ?? existing.maxScore,
      scoringRubric: updates.scoringRubric !== undefined ? updates.scoringRubric : existing.scoringRubric,
      evaluationPrompt: updates.evaluationPrompt !== undefined ? updates.evaluationPrompt : existing.evaluationPrompt,
    });
    if (!dimValidation.valid) {
      throw createHttpError(400, `평가 차원 유효성 검사 실패:\n${dimValidation.errors.join('\n')}`);
    }

    const siblings = await storage.getEvaluationDimensionsByCriteriaSet(existing.criteriaSetId);

    if (updates.key && updates.key !== existing.key) {
      const duplicateKey = siblings.find((d: any) => d.key === updates.key && d.id !== id);
      if (duplicateKey) {
        throw createHttpError(400, `평가 차원 키 "${updates.key}"가 이미 존재합니다. 다른 키를 사용하세요.`);
      }
    }

    // Validate the full post-change set (count ≥ 3, rubric ≥ 5 per active dimension).
    // Weight-sum (100%) check is skipped here — deferred to request-review stage.
    const postUpdateDims = siblings.map((d: any) =>
      d.id === id
        ? {
            key: updates.key ?? d.key,
            name: updates.name ?? d.name,
            weight: updates.weight ?? d.weight,
            minScore: updates.minScore ?? d.minScore,
            maxScore: updates.maxScore ?? d.maxScore,
            isActive: updates.isActive !== undefined ? updates.isActive : d.isActive,
            scoringRubric: updates.scoringRubric !== undefined ? updates.scoringRubric : d.scoringRubric,
            evaluationPrompt: updates.evaluationPrompt !== undefined ? updates.evaluationPrompt : d.evaluationPrompt,
          }
        : d
    );
    const postUpdateSetValidation = validateEvaluationCriteriaSet(postUpdateDims, { skipWeightValidation: true, skipMinDimensions: true });
    if (!postUpdateSetValidation.valid) {
      throw createHttpError(400, `세트 전체 유효성 검사 실패:\n${postUpdateSetValidation.errors.join('\n')}`);
    }

    const updated = await storage.updateEvaluationDimension(id, updates);
    res.json(updated);
  }));

  router.delete("/api/admin/evaluation-dimensions/:id", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { id } = req.params;

    const existing = await storage.getEvaluationDimension(id);
    if (!existing) {
      throw createHttpError(404, "Evaluation dimension not found");
    }

    const parentSetForDelete = await storage.getEvaluationCriteriaSet(existing.criteriaSetId);
    await assertOperatorRubricAccess(parentSetForDelete, (req as any).user);
    if (parentSetForDelete?.status === 'archived') {
      throw createHttpError(409, "보관된 루브릭의 차원은 삭제할 수 없습니다.");
    }
    if (parentSetForDelete?.status === 'approved') {
      throw createHttpError(409, "승인된 루브릭의 차원은 삭제할 수 없습니다. 먼저 '새 버전 만들기'를 통해 초안 버전을 생성한 후 수정하세요.");
    }

    // Validate the full post-delete set (count ≥ 3).
    // Weight-sum (100%) check is skipped here — deferred to request-review stage.
    const siblings = await storage.getEvaluationDimensionsByCriteriaSet(existing.criteriaSetId);
    const postDeleteDims = siblings.filter((d: any) => d.id !== id);
    const postDeleteSetValidation = validateEvaluationCriteriaSet(postDeleteDims, { skipWeightValidation: true, skipMinDimensions: true });
    if (!postDeleteSetValidation.valid) {
      throw createHttpError(400, `삭제 후 세트 유효성 검사 실패:\n${postDeleteSetValidation.errors.join('\n')}`);
    }

    await storage.deleteEvaluationDimension(id);
    res.json({ success: true });
  }));

  router.get("/api/admin/evaluation-criteria/:id/translations", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "평가 기준 세트를 찾을 수 없습니다");
    await assertOperatorRubricAccess(existing, req.user);
    const translations = await storage.getEvaluationCriteriaSetTranslations(id);
    res.json(translations);
  }));

  router.post("/api/admin/evaluation-criteria/:id/auto-translate", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const criteriaSet = await storage.getEvaluationCriteriaSetWithDimensions(id);
    if (!criteriaSet) {
      throw createHttpError(404, "평가 기준 세트를 찾을 수 없습니다");
    }
    await assertOperatorRubricAccess(criteriaSet, req.user);

    // 원문 언어는 관리자 UI 언어가 아니라 저장된 원문에서 판정한다.
    const sourceLocale = detectContentLocale(criteriaSet.name, criteriaSet.description);
    const languages = await storage.getActiveSupportedLanguages();
    const targetLocales = languages.filter(l => l.code !== sourceLocale).map(l => l.code);

    const languageNames: Record<string, string> = {
      'ko': 'Korean (한국어)',
      'en': 'English',
      'ja': 'Japanese (日本語)',
      'zh': 'Chinese Simplified (简体中文)',
    };

    let translatedCount = 0;
    const failedLocales: { locale: string; reason: string }[] = [];

    await storage.upsertEvaluationCriteriaSetTranslation({
      criteriaSetId: id,
      locale: sourceLocale,
      sourceLocale: sourceLocale,
      isOriginal: true,
      name: criteriaSet.name,
      description: criteriaSet.description || null,
      isMachineTranslated: false,
      isReviewed: true,
    });

    for (const dim of criteriaSet.dimensions || []) {
      await storage.upsertEvaluationDimensionTranslation({
        dimensionId: dim.id,
        locale: sourceLocale,
        sourceLocale: sourceLocale,
        isOriginal: true,
        name: dim.name,
        description: dim.description || null,
        scoringRubric: dim.scoringRubric || null,
        isMachineTranslated: false,
        isReviewed: true,
      });
    }

    const aiService = await getAIServiceForFeature('translation');
    let fatalError: string | undefined;

    for (const targetLocale of targetLocales) {
      if (fatalError) break;

      const setPrompt = `Translate the following ${languageNames[sourceLocale] || sourceLocale} evaluation criteria set into ${languageNames[targetLocale] || targetLocale}. 
This is for a workplace communication training system. Maintain professional tone.
Return ONLY valid JSON.

Source:
Name: ${criteriaSet.name}
Description: ${criteriaSet.description || ''}

Return JSON: {"name": "translated name", "description": "translated description"}`;

      try {
        const setResponse = await aiService.generateText(setPrompt);
        const setJsonMatch = setResponse.match(/\{[\s\S]*\}/);
        if (setJsonMatch) {
          const setTranslation = JSON.parse(setJsonMatch[0]);
          await storage.upsertEvaluationCriteriaSetTranslation({
            criteriaSetId: id,
            locale: targetLocale,
            sourceLocale: sourceLocale,
            isOriginal: false,
            name: setTranslation.name,
            description: setTranslation.description,
            isMachineTranslated: true,
            isReviewed: false,
          });
          translatedCount++;
        }
      } catch (e) {
        console.error(`Failed to translate criteria set ${id} to ${targetLocale}:`, e);
        const classified = classifyTranslationError(e);
        failedLocales.push({ locale: targetLocale, reason: classified.userMessage });
        if (classified.isFatal) { fatalError = classified.userMessage; break; }
      }

      for (const dim of criteriaSet.dimensions || []) {
        if (fatalError) break;
        const rubricText = dim.scoringRubric?.map((r: any) =>
          `Score ${r.score} (${r.label}): ${r.description}${r.behaviorAnchor ? `\n  behaviorAnchor: ${r.behaviorAnchor}` : ''}`
        ).join('\n') || '';

        const dimPrompt = `Translate the following ${languageNames[sourceLocale] || sourceLocale} evaluation dimension into ${languageNames[targetLocale] || targetLocale}. 
This is for a workplace communication training system. Maintain professional tone.
Return ONLY valid JSON.

Source:
Name: ${dim.name}
Description: ${dim.description || ''}
Scoring Rubric:
${rubricText}

Return JSON: {
  "name": "translated name",
  "description": "translated description",
  "scoringRubric": [{"score": 1, "label": "label", "description": "description", "behaviorAnchor": "translated anchor if the source has one"}, ...]
}`;

        try {
          const dimResponse = await aiService.generateText(dimPrompt);
          const dimJsonMatch = dimResponse.match(/\{[\s\S]*\}/);
          if (dimJsonMatch) {
            const dimTranslation = JSON.parse(dimJsonMatch[0]);
            await storage.upsertEvaluationDimensionTranslation({
              dimensionId: dim.id,
              locale: targetLocale,
              sourceLocale: sourceLocale,
              isOriginal: false,
              name: dimTranslation.name,
              description: dimTranslation.description,
              scoringRubric: dimTranslation.scoringRubric,
              isMachineTranslated: true,
              isReviewed: false,
            });
            translatedCount++;
          }
        } catch (e) {
          console.error(`Failed to translate dimension ${dim.id} to ${targetLocale}:`, e);
          const classified = classifyTranslationError(e);
          if (classified.isFatal) { fatalError = classified.userMessage; break; }
        }
      }
    }

    res.json({
      success: true,
      message: `${translatedCount}개 항목이 번역되었습니다`,
      translatedCount,
      targetLocales,
      failedLocales,
      ...(fatalError ? { fatalError } : {}),
    });
  }));

  // ── 언어별 대화 난이도 설정 ──
  const requireDifficultyLanguage = (value: unknown): ContentLocale => {
    if (value === undefined || value === '') return 'ko';
    const language = toContentLocale(value);
    if (!language) throw createHttpError(400, "Unsupported language");
    return language;
  };
  const requireLevel = (value: string): number => {
    const level = Number(value);
    if (!Number.isInteger(level) || level < 1 || level > 4) throw createHttpError(400, "Invalid level. Must be 1-4.");
    return level;
  };
  const toDifficultySetting = (level: number, body: any) => {
    const { name, description, responseLength, tone, pressure, feedback, constraints } = body ?? {};
    if (!name || !description || !responseLength || !tone || !pressure || !feedback) return null;
    return { level, name, description, responseLength, tone, pressure, feedback, constraints: constraints || [] };
  };
  const saveDifficultySetting = (setting: { level: number }, language: ContentLocale, userId?: string) =>
    storage.upsertSystemSetting({
      category: DIFFICULTY_CATEGORY,
      key: difficultySettingKey(setting.level, language),
      value: JSON.stringify(setting),
      description: `Difficulty level ${setting.level} settings (${language})`,
      updatedBy: userId,
    });
  const loadDifficultySettings = async (language: ContentLocale) =>
    resolveDifficultySettings(await storage.getSystemSettingsByCategory(DIFFICULTY_CATEGORY), language);

  router.get("/api/admin/difficulty-settings", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    res.json(await loadDifficultySettings(requireDifficultyLanguage(req.query.lang)));
  }));

  router.get("/api/admin/difficulty-settings/:level", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const level = requireLevel(req.params.level);
    res.json((await loadDifficultySettings(requireDifficultyLanguage(req.query.lang)))[level]);
  }));

  router.put("/api/admin/difficulty-settings/:level", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const level = requireLevel(req.params.level);
    const language = requireDifficultyLanguage(req.query.lang);
    const setting = toDifficultySetting(level, req.body);
    if (!setting) throw createHttpError(400, "Missing required fields");
    await saveDifficultySetting(setting, language, (req.user as any)?.id);
    await refreshAfterDifficultyWrite();
    res.json({ success: true, language, setting });
  }));

  router.put("/api/admin/difficulty-settings", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { settings } = req.body;
    if (!settings || typeof settings !== 'object') {
      throw createHttpError(400, "Settings must be an object with level keys");
    }
    const language = requireDifficultyLanguage(req.query.lang);
    const savedSettings: Record<number, any> = {};
    for (const [levelKey, body] of Object.entries(settings)) {
      const level = Number(levelKey);
      if (!Number.isInteger(level) || level < 1 || level > 4) continue;
      const setting = toDifficultySetting(level, body);
      if (!setting) continue;
      await saveDifficultySetting(setting, language, (req.user as any)?.id);
      savedSettings[level] = setting;
    }
    await refreshAfterDifficultyWrite();
    res.json({ success: true, language, settings: savedSettings });
  }));

  router.post("/api/evaluation-criteria/generate-rubric-anchors", isAuthenticated, isOperatorOrAdmin, checkTokenQuota, asyncHandler(async (req, res) => {
    const { dimensionName, dimensionDescription, minScore, maxScore, positiveOverview, negativeOverview, rubricScores, language } = req.body;
    const outputLocale = toContentLocale(language) ?? 'ko';

    if (!dimensionName) throw createHttpError(400, "dimensionName is required");
    if (!positiveOverview && !negativeOverview) throw createHttpError(400, "긍정적 행동 개요 또는 부정적 행동 개요 중 하나 이상을 입력하세요.");

    let scores: number[];
    if (Array.isArray(rubricScores) && rubricScores.length === 5 && rubricScores.every((s: any) => typeof s === 'number')) {
      scores = rubricScores;
    } else {
      const scoreMin = typeof minScore === 'number' ? minScore : 1;
      const scoreMax = typeof maxScore === 'number' ? maxScore : 10;
      const step = (scoreMax - scoreMin) / 4;
      scores = [];
      for (let i = 0; i < 5; i++) {
        scores.push(Math.round(scoreMin + step * i));
      }
      scores[4] = scoreMax;
    }

    const LABELS = RUBRIC_LEVEL_LABELS[outputLocale];

    const prompt = `You are an expert rubric designer for workplace communication training.

Dimension: ${dimensionName}
${dimensionDescription ? `Description: ${dimensionDescription}` : ''}
Score range: ${scores[0]} to ${scores[4]} (5 levels: ${scores.join(', ')})

Positive behavior overview (high performers exhibit):
${positiveOverview || '(not provided)'}

Negative behavior overview (low performers exhibit):
${negativeOverview || '(not provided)'}

Generate behavior anchors and indicators for each of the 5 score levels. Each level should describe concrete, observable behaviors a rater would witness during a roleplay conversation.

Return ONLY valid JSON in this exact format:
[
  {
    "score": ${scores[0]},
    "behaviorAnchor": "Concrete observable behavior description for score ${scores[0]} (${LABELS[0]})",
    "positiveIndicators": ["specific positive phrase or action 1", "specific positive phrase or action 2"],
    "negativeIndicators": ["specific problem or missing behavior 1", "specific problem or missing behavior 2"]
  },
  {
    "score": ${scores[1]},
    "behaviorAnchor": "Concrete observable behavior description for score ${scores[1]} (${LABELS[1]})",
    "positiveIndicators": ["..."],
    "negativeIndicators": ["..."]
  },
  {
    "score": ${scores[2]},
    "behaviorAnchor": "...",
    "positiveIndicators": ["..."],
    "negativeIndicators": ["..."]
  },
  {
    "score": ${scores[3]},
    "behaviorAnchor": "...",
    "positiveIndicators": ["..."],
    "negativeIndicators": ["..."]
  },
  {
    "score": ${scores[4]},
    "behaviorAnchor": "...",
    "positiveIndicators": ["..."],
    "negativeIndicators": ["..."]
  }
]

Write in ${OUTPUT_LANGUAGE[outputLocale]}. Each behaviorAnchor should be 1-2 sentences with a specific quoted example where appropriate. Each indicators array should have 2-3 items.`;

    const startMs = Date.now();
    const [aiService, rubricModel] = await Promise.all([
      getAIServiceForFeature('feedback'),
      getModelForFeature('feedback'),
    ]);
    const raw = await aiService.generateText(prompt);
    const durationMs = Date.now() - startMs;

    const estimatedPromptTokens = Math.ceil(prompt.length / 4);
    const estimatedCompletionTokens = Math.ceil(raw.length / 4);

    const user = req.user as any;
    trackUsage({
      feature: 'feedback',
      model: rubricModel,
      provider: rubricModel.startsWith('gpt') ? 'openai' : 'gemini',
      promptTokens: estimatedPromptTokens,
      completionTokens: estimatedCompletionTokens,
      tokensEstimated: true,
      userId: user?.id,
      durationMs,
      metadata: { type: 'rubric_anchor_generation', dimensionName },
    }).catch(() => {});

    const jsonMatch = raw.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw createHttpError(500, "AI가 유효한 JSON을 반환하지 않았습니다. 다시 시도해 주세요.");

    let anchors: any[];
    try {
      anchors = JSON.parse(jsonMatch[0]);
    } catch {
      throw createHttpError(500, "AI 응답 파싱에 실패했습니다. 다시 시도해 주세요.");
    }

    if (!Array.isArray(anchors) || anchors.length !== 5) {
      throw createHttpError(500, "AI가 올바른 형식의 루브릭을 생성하지 못했습니다. 다시 시도해 주세요.");
    }

    res.json(anchors);
  }));

  // ── 세트 수준 퓨샷 예시 CRUD ──

  router.get("/api/admin/evaluation-criteria/:id/set-few-shot-examples", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, req.user);
    const examples = await storage.getCriteriaSetFewShotExamples(id);
    res.json(examples);
  }));

  router.post("/api/admin/evaluation-criteria/:id/set-few-shot-examples", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, req.user);

    const { context, transcript, dimensionScores, isActive } = req.body;
    if (!transcript || typeof transcript !== 'string' || !transcript.trim()) {
      throw createHttpError(400, "transcript is required");
    }
    if (!Array.isArray(dimensionScores) || dimensionScores.length === 0) {
      throw createHttpError(400, "dimensionScores must be a non-empty array");
    }
    for (const ds of dimensionScores) {
      if (!ds.key || !ds.name || typeof ds.score !== 'number' || ds.score < 1 || ds.score > 10) {
        throw createHttpError(400, "Each dimensionScore must have key, name, score (1-10), and rationale");
      }
    }

    const example = await storage.createCriteriaSetFewShotExample({
      criteriaSetId: id,
      sourceFeedbackId: null,
      context: context?.trim() || null,
      transcript: transcript.trim(),
      dimensionScores,
      isActive: isActive !== false,
    });
    res.status(201).json(example);
  }));

  router.post("/api/admin/evaluation-criteria/:id/set-few-shot-examples/from-feedback", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const { feedbackId } = req.body;
    if (!feedbackId) throw createHttpError(400, "feedbackId is required");

    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, req.user);

    // rubricSnapshot.id 기준으로 이 루브릭 계열의 피드백만 허용 (cross-org 방지)
    const rootId = existing.parentSetId || existing.id;
    let familyIds = new Set<string>([existing.id]);
    try {
      const versionHistory = await storage.getEvaluationCriteriaSetVersionHistory(rootId);
      for (const v of versionHistory) familyIds.add(v.id);
    } catch { /* version history optional */ }

    const allFeedbacks = await storage.getAllFeedbacks();
    const feedback = allFeedbacks.find((f: any) => {
      if (f.id !== feedbackId) return false;
      const snapshotId = f.rubricSnapshot?.id;
      // rubricSnapshot이 있으면 계열 일치 여부 확인
      if (snapshotId) return familyIds.has(snapshotId);
      // rubricSnapshot 없는 구형 피드백: 관리자만 허용
      return req.user?.role === 'admin';
    });
    if (!feedback) throw createHttpError(404, "Feedback not found or not accessible for this rubric");

    const snapshot: any[] = feedback.conversationSnapshot || [];
    const transcriptLines: string[] = [];
    for (const msg of snapshot) {
      const role = msg.role === 'user' ? '사용자' : msg.role === 'assistant' ? 'AI' : (msg.speaker || msg.role || '화자');
      const content = msg.content || msg.text || '';
      if (content) transcriptLines.push(`${role}: ${content}`);
    }
    const transcript = transcriptLines.join('\n') || '(대화 내역 없음)';

    const dimensions = await storage.getEvaluationDimensionsByCriteriaSet(id);
    const dimMap = new Map(dimensions.map((d: any) => [d.key, d]));

    const scores: any[] = feedback.scores || [];
    const dimensionScores = scores
      .map((s: any) => {
        const dim = dimMap.get(s.category);
        return {
          key: s.category,
          name: dim?.name || s.name || s.category,
          score: Math.max(1, Math.min(10, Math.round(s.score))),
          rationale: s.feedback || '',
        };
      })
      .filter((ds: any) => dimMap.has(ds.key));

    if (dimensionScores.length === 0) {
      throw createHttpError(400, "이 피드백의 차원이 현재 세트의 차원과 일치하지 않습니다. 같은 루브릭으로 채점된 피드백을 선택하세요.");
    }

    const example = await storage.createCriteriaSetFewShotExample({
      criteriaSetId: id,
      sourceFeedbackId: feedbackId,
      context: null,
      transcript,
      dimensionScores,
      isActive: true,
    });
    res.status(201).json(example);
  }));

  router.patch("/api/admin/evaluation-criteria/set-few-shot-examples/:exampleId", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { exampleId } = req.params;

    const example = await storage.getCriteriaSetFewShotExampleById(exampleId);
    if (!example) throw createHttpError(404, "Few-shot example not found");
    const parentSet = await storage.getEvaluationCriteriaSet(example.criteriaSetId);
    if (!parentSet) throw createHttpError(404, "Parent criteria set not found");
    await assertOperatorRubricAccess(parentSet, req.user);

    const { isActive, context, transcript, dimensionScores } = req.body;
    const patch: Record<string, any> = {};
    if (typeof isActive === 'boolean') patch.isActive = isActive;
    if (context !== undefined) patch.context = context?.trim() || null;
    if (transcript !== undefined) {
      if (!transcript?.trim()) throw createHttpError(400, "transcript cannot be empty");
      patch.transcript = transcript.trim();
    }
    if (dimensionScores !== undefined) {
      if (!Array.isArray(dimensionScores)) throw createHttpError(400, "dimensionScores must be an array");
      patch.dimensionScores = dimensionScores;
    }
    const updated = await storage.updateCriteriaSetFewShotExample(exampleId, patch);
    res.json(updated);
  }));

  router.delete("/api/admin/evaluation-criteria/set-few-shot-examples/:exampleId", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { exampleId } = req.params;

    const example = await storage.getCriteriaSetFewShotExampleById(exampleId);
    if (!example) throw createHttpError(404, "Few-shot example not found");
    const parentSet = await storage.getEvaluationCriteriaSet(example.criteriaSetId);
    if (!parentSet) throw createHttpError(404, "Parent criteria set not found");
    await assertOperatorRubricAccess(parentSet, req.user);

    await storage.deleteCriteriaSetFewShotExample(exampleId);
    res.json({ ok: true });
  }));

  // ── 세트 수준 피드백 목록 조회 (퓨샷 예시 가져오기용) ──
  // rubricSnapshot.id 기준으로 해당 루브릭으로 채점된 피드백만 반환 (cross-org 노출 방지)
  router.get("/api/admin/feedbacks", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { criteriaSetId } = req.query;
    if (!criteriaSetId || typeof criteriaSetId !== 'string') {
      throw createHttpError(400, "criteriaSetId query parameter is required");
    }

    const criteriaSet = await storage.getEvaluationCriteriaSet(criteriaSetId);
    if (!criteriaSet) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(criteriaSet, req.user);

    // 버전 계열 ID 수집 (현재 세트 + 같은 parentSetId를 공유하는 이전 버전들)
    const rootId = criteriaSet.parentSetId || criteriaSet.id;
    let familyIds = new Set<string>([criteriaSet.id]);
    try {
      const versionHistory = await storage.getEvaluationCriteriaSetVersionHistory(rootId);
      for (const v of versionHistory) familyIds.add(v.id);
    } catch { /* version history optional */ }

    const allFeedbacks = await storage.getAllFeedbacks();

    const compatible = allFeedbacks
      .filter((f: any) => {
        // 기본: rubricSnapshot.id가 버전 계열에 속하는 경우 (authoritative linkage)
        const snapshotId = f.rubricSnapshot?.id;
        if (snapshotId) return familyIds.has(snapshotId);
        // 구형 피드백(rubricSnapshot 없음): 관리자만 접근, 운영자는 제외
        return req.user?.role === 'admin';
      })
      .slice(0, 200)
      .map((f: any) => ({
        id: f.id,
        overallScore: f.overallScore,
        createdAt: f.createdAt,
        conversationId: f.conversationId,
        scores: f.scores || [],
      }));

    res.json(compatible);
  }));

  // ── 채점 로직 역산 → 차원 기준 생성 ──
  router.post("/api/admin/evaluation-criteria/:id/infer-dimension-criteria", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const outputLocale = toContentLocale(req.body?.language) ?? 'ko';
    const { id } = req.params;
    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, req.user);

    const activeExamples = await storage.getActiveCriteriaSetFewShotExamples(id);
    if (activeExamples.length === 0) {
      throw createHttpError(400, "활성 예시가 없습니다. 먼저 채점 예시를 등록하고 활성화하세요.");
    }

    const dimensions = await storage.getEvaluationDimensionsByCriteriaSet(id);
    if (dimensions.length === 0) {
      throw createHttpError(400, "평가 차원이 없습니다.");
    }

    const aiService = await getAIServiceForFeature('feedback');
    const model = await getModelForFeature('feedback');

    const results = await Promise.all(
      dimensions.map(async (dim: any) => {
        const dimExamples = activeExamples
          .map((ex: any) => {
            const ds = (ex.dimensionScores as any[]).find((d: any) => d.key === dim.key);
            if (!ds) return null;
            return { transcript: ex.transcript, score: ds.score, rationale: ds.rationale };
          })
          .filter(Boolean);

        if (dimExamples.length === 0) {
          return null;
        }

        const examplesText = dimExamples.map((ex: any, i: number) =>
          `예시 ${i + 1} (점수: ${ex.score}/10):\n[대화]\n${ex.transcript}\n[채점 근거] ${ex.rationale}`
        ).join('\n\n---\n\n');

        const prompt = `당신은 전문 평가 루브릭 설계 전문가입니다.

아래는 "${dim.name}" 차원에 대해 실제 사람이 채점한 대화 예시들입니다.
${dim.description ? `차원 설명: ${dim.description}\n` : ''}
각 예시의 점수와 채점 근거를 분석해서:
1. 높은 점수와 낮은 점수를 결정하는 구체적인 대화 행동 패턴을 역산하세요.
2. 역산된 패턴을 바탕으로 1·3·5·7·10점 각 수준의 행동 앵커(관찰 가능한 구체적 행동 묘사)를 생성하세요.
3. 이 차원을 AI가 일관되게 채점하기 위한 평가 판단 프롬프트를 생성하세요.

[채점 예시들]
${examplesText}

반드시 아래 JSON 형식으로만 응답하세요 (다른 텍스트 없이):
{
  "scoringRubric": [
    {"score": 1, "label": "매우 미흡", "description": "간략 설명", "behaviorAnchor": "관찰 가능한 구체적 행동 묘사 (1-2문장, 구체적 예시 포함)"},
    {"score": 3, "label": "미흡", "description": "간략 설명", "behaviorAnchor": "관찰 가능한 구체적 행동 묘사"},
    {"score": 5, "label": "보통", "description": "간략 설명", "behaviorAnchor": "관찰 가능한 구체적 행동 묘사"},
    {"score": 7, "label": "우수", "description": "간략 설명", "behaviorAnchor": "관찰 가능한 구체적 행동 묘사"},
    {"score": 10, "label": "탁월", "description": "간략 설명", "behaviorAnchor": "관찰 가능한 구체적 행동 묘사"}
  ],
  "evaluationPrompt": "AI 채점 시 이 차원을 어떻게 평가해야 하는지 구체적 지침 (2-4문장)"
}

Write every label, description, behaviorAnchor and evaluationPrompt value in ${OUTPUT_LANGUAGE[outputLocale]}.`;

        const startMs = Date.now();
        const raw = await aiService.generateText(prompt);
        const durationMs = Date.now() - startMs;

        trackUsage({
          feature: 'feedback',
          model,
          provider: model.startsWith('gpt') ? 'openai' : 'gemini',
          promptTokens: Math.ceil(prompt.length / 4),
          completionTokens: Math.ceil(raw.length / 4),
          tokensEstimated: true,
          userId: req.user?.id,
          durationMs,
          metadata: { type: 'infer_dimension_criteria', dimensionKey: dim.key },
        }).catch(() => {});

        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        if (!jsonMatch) return null;
        let parsed: any;
        try { parsed = JSON.parse(jsonMatch[0]); } catch { return null; }
        if (!parsed?.scoringRubric || !Array.isArray(parsed.scoringRubric)) return null;

        return {
          dimensionKey: dim.key,
          dimensionName: dim.name,
          scoringRubric: parsed.scoringRubric,
          evaluationPrompt: parsed.evaluationPrompt || '',
          exampleCount: dimExamples.length,
        };
      })
    );

    const validResults = results.filter(Boolean);
    if (validResults.length === 0) {
      throw createHttpError(500, "AI가 기준을 생성하지 못했습니다. 예시를 더 추가하거나 다시 시도해 주세요.");
    }

    res.json(validResults);
  }));

  // ── 역산된 차원 기준 적용 ──
  router.post("/api/admin/evaluation-criteria/:id/apply-inferred-criteria", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { id } = req.params;
    const { criteria } = req.body;

    if (!Array.isArray(criteria) || criteria.length === 0) {
      throw createHttpError(400, "criteria 배열이 필요합니다");
    }

    const existing = await storage.getEvaluationCriteriaSet(id);
    if (!existing) throw createHttpError(404, "Evaluation criteria set not found");
    await assertOperatorRubricAccess(existing, req.user);

    if (existing.status === 'archived') {
      throw createHttpError(409, "보관된 루브릭에는 기준을 적용할 수 없습니다.");
    }

    const dimensions = await storage.getEvaluationDimensionsByCriteriaSet(id);
    const dimMap = new Map(dimensions.map((d: any) => [d.key, d]));

    const updated = [];
    for (const c of criteria) {
      if (!c.dimensionKey || !c.scoringRubric) continue;
      const dim = dimMap.get(c.dimensionKey);
      if (!dim) continue;
      const updatedDim = await storage.updateEvaluationDimension(dim.id, {
        scoringRubric: c.scoringRubric,
        evaluationPrompt: c.evaluationPrompt || dim.evaluationPrompt,
      });
      updated.push(updatedDim);
    }

    res.json({ updated: updated.length, dimensions: updated });
  }));

  router.post("/api/admin/difficulty-settings/reset", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const language = requireDifficultyLanguage(req.query.lang);
    const settings = getDefaultDifficultySettings(language);
    for (const setting of Object.values(settings)) {
      await saveDifficultySetting(setting, language, (req.user as any)?.id);
    }
    await refreshAfterDifficultyWrite();
    res.json({ success: true, language, settings });
  }));

  return router;
}
