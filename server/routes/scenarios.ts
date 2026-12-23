import { learnerScenario } from '../services/learnerProjection';
import { publicSolutionCatalog } from '../services/solutionCatalog';
import { isConversationLanguage } from '../../shared/conversationLanguage';
import { Router } from "express";
import { storage } from "../storage";
import { fileManager } from "../services/fileManager";
import { transformScenariosMedia } from "../services/gcsStorage";
import { getMemberAccessibleCategoryIds } from "../services/scenarioAccess";
import { isApprovedIntegrationMember } from "../services/externalScenarios";
import { getOperatorAccessibleCategoryIds, asyncHandler, createHttpError } from "./routerHelpers";
import { resolveScenarioPersonasForRuntime, resolveScenariosPersonasForRuntime } from "../services/personaImageResolver";

export default function createScenariosRouter(isAuthenticated: any) {
  const router = Router();

  router.get('/solution-catalog', asyncHandler(async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('Access-Control-Allow-Origin', '*');
    res.json(await publicSolutionCatalog(storage, process.env.ROLEPLAYX_SOLUTION_APPROVALS));
  }));

  router.get("/stats", asyncHandler(async (req, res) => {
    const stats = await storage.getScenarioStats();
    res.json(stats);
  }));

  router.get("/", asyncHandler(async (req, res) => {
    const allScenarios = await fileManager.getAllScenarios();
    const categoryIdParam = req.query.categoryId as string | undefined;

    const token = (req as any).cookies?.token || (req.headers.authorization?.split(' ')[1]);

    res.set('Cache-Control', 'private, no-store');
    let userLanguage = 'ko';
    let userOrganizationId: string | null = null;
    let userCompanyId: string | null = null;
    let isStaffViewer = false;
    // 일반 사용자에게는 공개 시나리오만 노출
    let scenarios = allScenarios.filter((s: any) => s.isPublic === true);
    let filteredScenarios = scenarios;

    if (token) {
      try {
        const jwt = await import('jsonwebtoken');
        const decoded = jwt.default.verify(token, process.env.JWT_SECRET!) as any;
        const user = await storage.getUser(decoded.userId);

        if (user) {
          userLanguage = (user as any).preferredLanguage || 'ko';
          userOrganizationId = (user as any).organizationId || (user as any).assignedOrganizationId || null;
          userCompanyId = (user as any).companyId || (user as any).assignedCompanyId || null;
          isStaffViewer = user.role === 'admin' || user.role === 'operator';

          const isGuestAccount = user.email === 'guest@mothle.com';
          if (isGuestAccount) {
            filteredScenarios = scenarios.filter((s: any) => s.isDemo === true);
          } else if (user.role === 'admin') {
            // 시스템 관리자는 외부 연결용 시나리오도 목록에서 확인·검증할 수 있다.
            const adminVisible = allScenarios.filter((s: any) => s.isPublic === true || s.isExternalPublic === true);
            filteredScenarios = adminVisible;
            if (categoryIdParam) {
              filteredScenarios = adminVisible.filter((s: any) =>
                String(s.categoryId) === String(categoryIdParam)
              );
            }
          } else if (user.role !== 'operator' && await isApprovedIntegrationMember(user.id)) {
            // 외부 연동 회원: 기본 제공(외부 연결용) 시나리오 + 활성 조직에서 허용된 시나리오만 보인다.
            // 조직 배정이 없으면 전체 공개 목록으로 넘어가지 않고 기본 제공 시나리오만 보인다.
            const categorySet = new Set((await getMemberAccessibleCategoryIds(user)) ?? []);
            filteredScenarios = allScenarios.filter((s: any) =>
              s.isExternalPublic === true ||
              (s.isPublic === true && categorySet.has(String(s.categoryId)) &&
                (!categoryIdParam || String(s.categoryId) === String(categoryIdParam)))
            );
            if (categoryIdParam) filteredScenarios = filteredScenarios.filter((s: any) => String(s.categoryId) === String(categoryIdParam) || s.isExternalPublic === true);
          } else {
            const userWithAssignments = user as any;

            if (user.role === 'operator') {
              const accessibleCategoryIds = await getOperatorAccessibleCategoryIds(user);

              if (accessibleCategoryIds.length > 0) {
                if (categoryIdParam) {
                  if (accessibleCategoryIds.includes(String(categoryIdParam))) {
                    filteredScenarios = scenarios.filter((s: any) =>
                      String(s.categoryId) === String(categoryIdParam)
                    );
                  } else {
                    filteredScenarios = [];
                  }
                } else {
                  filteredScenarios = scenarios.filter((s: any) =>
                    accessibleCategoryIds.includes(String(s.categoryId))
                  );
                }
              } else {
                filteredScenarios = [];
              }
            } else {
              let accessibleCategoryIds: string[] = [];

              if (userWithAssignments.assignedCategoryId) {
                accessibleCategoryIds.push(userWithAssignments.assignedCategoryId);
              }

              if (userWithAssignments.organizationId || userWithAssignments.companyId) {
                try {
                  const allCategories = await storage.getAllCategories();

                  for (const cat of allCategories) {
                    const catAny = cat as any;
                    if (userWithAssignments.organizationId && catAny.organizationId === userWithAssignments.organizationId) {
                      if (!accessibleCategoryIds.includes(cat.id)) {
                        accessibleCategoryIds.push(cat.id);
                      }
                    } else if (userWithAssignments.companyId && catAny.companyId === userWithAssignments.companyId) {
                      if (!accessibleCategoryIds.includes(cat.id)) {
                        accessibleCategoryIds.push(cat.id);
                      }
                    }
                  }
                } catch (err) {
                  console.error('[Scenarios API] Error fetching categories for org filtering:', err);
                }
              }

              if (accessibleCategoryIds.length > 0) {
                filteredScenarios = scenarios.filter((s: any) =>
                  accessibleCategoryIds.includes(String(s.categoryId))
                );
              }
            }
          }
        }
      } catch (tokenError) {
        // Token verification failed - treat as unauthenticated user
      }
    }

    // Resolve inactive owning organizations so learners never see unrunnable 409 cards
    // and staff immediately see which organization is inactive.
    if (filteredScenarios.length > 0) {
      try {
        const [allCategories, allOrganizations, allCompanies] = await Promise.all([
          storage.getAllCategories(),
          storage.getAllOrganizations(),
          storage.getAllCompanies(),
        ]);
        const catOrgMap = new Map(allCategories.map((c: any) => [String(c.id), c.organizationId ?? null]));
        const orgMap = new Map(allOrganizations.map((o: any) => [String(o.id), o]));
        const companyMap = new Map(allCompanies.map((c: any) => [String(c.id), c]));

        filteredScenarios = filteredScenarios
          .map((s: any) => {
            if (s.isExternalPublic === true && !s.organizationId) return s;
            const ownerOrgId = s.organizationId ?? (s.categoryId ? catOrgMap.get(String(s.categoryId)) : null) ?? null;
            if (!ownerOrgId) return s;
            const org = orgMap.get(String(ownerOrgId));
            const company = org ? companyMap.get(String(org.companyId)) : null;
            if (!org || !company || !org.isActive || !company.isActive) {
              if (!isStaffViewer) return null;
              const label = !org
                ? "알 수 없는 조직"
                : !org.isActive
                  ? org.name
                  : `${company?.name ?? "알 수 없는 회사"} / ${org.name}`;
              return { ...s, inactiveOrganizationName: label };
            }
            return s;
          })
          .filter(Boolean);
      } catch (err) {
        console.warn('[Scenarios API] Failed to annotate inactive organization status:', err);
      }
    }

    if (isConversationLanguage(req.query.lang)) userLanguage = req.query.lang;
    {
      const translatedScenarios = await Promise.all(
        filteredScenarios.map(async (scenario: any) => {
          if ((scenario.sourceLocale || "ko") === userLanguage) return scenario;
          try {
            const translation = await storage.getScenarioTranslation(scenario.id, userLanguage);
            if (translation) {
              return {
                ...scenario,
                title: translation.title || scenario.title,
                description: translation.description || scenario.description,
                skills: Array.isArray((translation as any).skills) && (translation as any).skills.length > 0
                  ? (translation as any).skills
                  : scenario.skills,
                context: {
                  ...scenario.context,
                  situation: translation.situation || scenario.context?.situation,
                  timeline: translation.timeline || scenario.context?.timeline,
                  stakes: translation.stakes || scenario.context?.stakes,
                  playerRoleText: translation.playerRole || null,
                },
                objectives: translation.objectives || scenario.objectives,
                successCriteria: {
                  optimal: translation.successCriteriaOptimal || scenario.successCriteria?.optimal,
                  good: translation.successCriteriaGood || scenario.successCriteria?.good,
                  acceptable: translation.successCriteriaAcceptable || scenario.successCriteria?.acceptable,
                  failure: translation.successCriteriaFailure || scenario.successCriteria?.failure,
                },
                _translated: true,
                _translationLocale: userLanguage,
              };
            }
            return scenario;
          } catch (err) {
            console.error(`[Scenarios API] Translation fetch error for ${scenario.id}:`, err);
            return scenario;
          }
        })
      );
      const imageResolvedScenarios = await resolveScenariosPersonasForRuntime(translatedScenarios, {
        language: userLanguage,
        organizationId: userOrganizationId,
        companyId: userCompanyId,
      });
      const transformedScenarios = await transformScenariosMedia(imageResolvedScenarios);
      return res.json(transformedScenarios.filter((s: any) => !s.isDeleted).map(learnerScenario));
    }

  }));

  router.get("/:scenarioId", isAuthenticated, asyncHandler(async (req, res) => {
    const scenario = await fileManager.getScenarioById(req.params.scenarioId);
    if (!scenario || (scenario as any).isDeleted) {
      throw createHttpError(404, "Scenario not found");
    }
    const user = (req as any).user;
    const isAdminOrOperator = user && (user.role === 'admin' || user.role === 'operator');
    const playBound = (req as any).playBinding?.playScenarioId === scenario.id;
    if (!isAdminOrOperator && !playBound && !(scenario as any).isPublic) {
      throw createHttpError(404, "Scenario not found");
    }

    // Enforce store entitlements for non-admins (includes plan-tier qualification)
    if (!isAdminOrOperator && !playBound && (scenario as any).storeListed && (scenario as any).storePackId) {
      const orgId = user?.assignedOrganizationId ?? user?.organizationId ?? null;
      const packId = (scenario as any).storePackId;
      const entitled = await storage.isOrgEntitledToPack(orgId, packId);
      if (!entitled) {
        const pack = await storage.getStorePack(packId);
        const err: any = createHttpError(403, "entitlement_required");
        err.code = "entitlement_required";
        err.pack_id = packId;
        err.pack_name = pack?.name ?? null;
        throw err;
      }
    }

    // 우선순위: 명시한 lang → 외부/게스트 대화 실행에 고정된 언어 → 사용자 프로필 언어
    let detailLanguage: string = user?.preferredLanguage || 'ko';
    const playRunId = (req as any).playBinding?.playRunId;
    if (playRunId && !isConversationLanguage(req.query.lang)) {
      const boundRun = await storage.getPersonaRun(playRunId).catch(() => undefined);
      if (isConversationLanguage(boundRun?.language)) detailLanguage = boundRun.language;
    }
    if (isConversationLanguage(req.query.lang)) detailLanguage = req.query.lang;
    const detailOrgId = user?.organizationId || user?.assignedOrganizationId || null;
    const detailCompanyId = user?.companyId || user?.assignedCompanyId || null;
    const resolvedScenario = await resolveScenarioPersonasForRuntime(scenario, {
      language: detailLanguage,
      organizationId: detailOrgId,
      companyId: detailCompanyId,
    });

    res.set('Cache-Control', 'private, no-store');
    res.json(learnerScenario(resolvedScenario));
  }));

  return router;
}
