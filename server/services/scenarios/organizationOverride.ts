import { storage } from "../../storage";
import { fileManager } from "../fileManager";
import { scenarioOverrideDataSchema, scenarioOverrideSchemaForDimensions, type ScenarioOverrideData } from "@shared/schema";
import { ORGANIZATION_OVERRIDE_KEY, resolveOverrideWeights } from "@shared/organizationOverride";
import { applyScenarioOverride } from "./overrideResolver";
import { assertImportedSnapshotComplete, EVALUATION_CRITERIA_SNAPSHOT_KEY, RUNTIME_PERSONA_PROFILE_KEY } from "../runtimeScenario";
import { createHttpError, loadEvaluationCriteria } from "../../routes/routerHelpers";
import { DEFAULT_DIMENSIONS } from "../evaluationEngine";

async function assertActiveOrganization(id: string) {
  const org = await storage.getOrganization(id);
  if (!org) {
    throw createHttpError(409, "연결된 조직을 찾을 수 없어 새 실행을 시작할 수 없습니다. 시나리오 또는 카테고리의 조직 설정을 확인해 주세요.");
  }
  const company = await storage.getCompany(org.companyId);
  if (!company) {
    throw createHttpError(409, `조직(${org.name})에 연결된 회사를 찾을 수 없어 새 실행을 시작할 수 없습니다.`);
  }
  if (!org.isActive) {
    throw createHttpError(409, `비활성화된 조직(${org.name})에는 새 실행을 적용할 수 없습니다. 관리자 메뉴에서 해당 조직을 활성화하거나 시나리오·카테고리의 소속 조직을 변경해 주세요.`);
  }
  if (!company.isActive) {
    throw createHttpError(409, `비활성화된 회사(${company.name}) 소속 조직(${org.name})에는 새 실행을 적용할 수 없습니다. 관리자 메뉴에서 회사 상태를 확인해 주세요.`);
  }
  return { org, company };
}

/** Management delegation is deliberately not considered learner membership. */
export async function resolveExecutionOrganization(user: any): Promise<string | null> {
  if (!user) throw createHttpError(401, "사용자를 확인할 수 없습니다");
  if (user.isActive === false) throw createHttpError(403, "비활성 사용자는 실행할 수 없습니다");
  const ids = Array.from(new Set([user.organizationId, user.assignedOrganizationId].filter(Boolean))) as string[];
  if (ids.length > 1) throw createHttpError(409, "조직 소속과 배정 조직이 다릅니다. 관리자가 소속을 확인해야 합니다");
  const id = ids[0] ?? null;
  if (!id) return null;
  const { org } = await assertActiveOrganization(id);
  for (const companyId of [user.companyId, user.assignedCompanyId].filter(Boolean)) {
    if (companyId !== org.companyId) throw createHttpError(409, "회사와 조직 소속이 일치하지 않습니다");
  }
  if (user.assignedCategoryId) {
    const category = await storage.getCategory(user.assignedCategoryId);
    if (!category || (category.organizationId && category.organizationId !== id)) {
      throw createHttpError(409, "카테고리 배정과 조직 소속이 일치하지 않습니다");
    }
  }
  return id;
}

export async function assertOrganizationContentAccess(organizationId: string | null, scenario: any) {
  if (scenario.isDeleted) throw createHttpError(410, "삭제된 시나리오입니다");
  // External-public scenarios without explicit scenario.organizationId are shared external content,
  // consistent with agentApi.ts (never locked to a category's organization).
  if (scenario.isExternalPublic === true && !scenario.organizationId) return;
  const category = scenario.categoryId ? await storage.getCategory(String(scenario.categoryId)) : null;
  const ownerIds = [scenario.organizationId, category?.organizationId].filter(Boolean);
  if (ownerIds.some(id => id !== organizationId)) throw createHttpError(403, "해당 조직에 사용 권한이 없는 조직 전용 콘텐츠입니다");
}

/** Staff tests use the content's organization, never turn delegation into learner membership. */
export async function resolveConversationOrganization(user: any, scenarioId: string): Promise<string | null> {
  if (!["admin", "operator"].includes(user?.role)) return resolveExecutionOrganization(user);
  if (user.isActive === false) throw createHttpError(403, "비활성 사용자는 실행할 수 없습니다");
  const source = await storage.getScenario(scenarioId);
  if (!source) throw createHttpError(404, "시나리오를 찾을 수 없습니다");
  const category = source.categoryId ? await storage.getCategory(String(source.categoryId)) : null;
  const categoryOrScenarioOwner = source.organizationId ?? category?.organizationId ?? null;
  if (user.role === "operator") {
    const allowed = categoryOrScenarioOwner
      ? await storage.canOperatorManageOrganization(user.id, categoryOrScenarioOwner)
      : source.categoryId && await storage.canOperatorManageCategory(user.id, String(source.categoryId));
    if (!allowed) throw createHttpError(403, "위임받은 조직 또는 카테고리의 시나리오만 테스트할 수 있습니다");
  }
  // External-public scenarios without explicit scenario.organizationId run without an org override,
  // matching Agent API behavior even if their category's organization is inactive.
  if (source.isExternalPublic === true && !source.organizationId) return null;
  // Staff do not inherit their unrelated learner assignment when testing shared content.
  return resolveExecutionOrganization({ id: user.id, role: user.role, organizationId: categoryOrScenarioOwner });
}

/** Returns a copy. Published/ContentX source objects are never modified. */
export async function loadOverrideBase(scenarioId: string, language = "ko") {
  const source = await storage.getScenario(scenarioId);
  if (!source) throw createHttpError(404, "시나리오를 찾을 수 없습니다");
  const version = await storage.getLatestPublishedVersion(scenarioId);
  if (source.contentxPackageId && !version) throw createHttpError(503, "게시 시나리오 스냅샷을 불러올 수 없습니다. 다시 시도하세요");
  const base: any = structuredClone(version?.contentSnapshot ?? source);
  if (version) {
    assertImportedSnapshotComplete(base);
    base.evaluationHarness = structuredClone(version.evaluationHarnessSnapshot ?? base.evaluationHarness ?? null);
  }
  if (!Object.prototype.hasOwnProperty.call(base, EVALUATION_CRITERIA_SNAPSHOT_KEY)) {
    base[EVALUATION_CRITERIA_SNAPSHOT_KEY] = await loadEvaluationCriteria(base, language as any) ?? {
      id: "builtin-default", name: "기본 평가기준", version: 1, dimensions: structuredClone(DEFAULT_DIMENSIONS),
    };
  }
  return { base, source, version };
}

export function buildOrganizationPreview(base: any, override: ScenarioOverrideData) {
  const dimensions = base[EVALUATION_CRITERIA_SNAPSHOT_KEY]?.dimensions ?? [];
  const resolved = resolveOverrideWeights(dimensions, override.evaluationWeights);
  const contextual = scenarioOverrideSchemaForDimensions(
    dimensions.filter((d: any) => d.isActive !== false).map((d: any) => d.key),
  ).safeParse(override);
  if (!contextual.success) {
    resolved.errors = Array.from(new Set([...resolved.errors, ...contextual.error.issues.map(issue => issue.message)]));
  }
  const defaults: ScenarioOverrideData = {
    terminology: base._terminology ?? {}, policyConstraints: base._policyConstraints ?? [],
    forbiddenPhrases: base._forbiddenPhrases ?? [], customIncidents: base._customIncidents ?? [],
    evaluationWeights: Object.fromEntries(resolved.dimensions.map(d => [d.key, d.baseWeight])),
  };
  return { base: defaults, override, effective: {
    terminology: { ...defaults.terminology, ...override.terminology },
    policyConstraints: [...(defaults.policyConstraints ?? []), ...(override.policyConstraints ?? [])],
    forbiddenPhrases: [...(defaults.forbiddenPhrases ?? []), ...(override.forbiddenPhrases ?? [])],
    customIncidents: [...(defaults.customIncidents ?? []), ...(override.customIncidents ?? [])],
    evaluationWeights: Object.fromEntries(resolved.dimensions.map(d => [d.key, d.weight])),
  }, ...resolved };
}

export async function captureOrganizationRunSnapshot(
  scenarioId: string, organizationId: string | null, language = "ko",
) {
  const { base, source, version } = await loadOverrideBase(scenarioId, language);
  await assertOrganizationContentAccess(organizationId, source);
  if (organizationId) {
    await assertActiveOrganization(organizationId);
  }
  // Failure is never reinterpreted as an absent override; no provider has been called.
  let record;
  try {
    record = organizationId ? await storage.getScenarioOverrideByOrgAndScenario(organizationId, scenarioId) : null;
  } catch {
    throw createHttpError(503, "조직 설정을 불러오지 못했습니다. 다시 시도하세요. 유료 실행은 시작되지 않았습니다");
  }
  const parsed = scenarioOverrideDataSchema.safeParse(record?.override ?? {});
  if (!parsed.success) throw createHttpError(422, "저장된 조직 설정이 유효하지 않습니다. 관리자가 설정을 수정해야 합니다");
  const override = parsed.data;
  const preview = buildOrganizationPreview(base, override);
  if (preview.errors.length) throw createHttpError(422, preview.errors.join("; "));
  // Include only explicitly overridden weights in the patch. The resolver
  // retains default rubric weights for prompt-only/unconfigured runs.
  const effective = applyScenarioOverride(base, { ...preview.effective, evaluationWeights: override.evaluationWeights });
  effective.personas = await Promise.all((base.personas ?? []).map(async (actor: any) => {
    if (actor[RUNTIME_PERSONA_PROFILE_KEY]) return structuredClone(actor);
    if (version?.contentSnapshot) return { ...actor, [RUNTIME_PERSONA_PROFILE_KEY]: structuredClone(actor) };
    const ref = actor.mbti ?? actor.personaRef?.replace(/\.json$/i, "");
    const profile = ref ? await fileManager.getPersonaByMBTI(ref) : null;
    const media = ref ? await fileManager.getPersonaAvatarSettings(actor.personaRef ?? ref) : null;
    return { ...actor, [RUNTIME_PERSONA_PROFILE_KEY]: { ...(profile ?? actor), ...media } };
  }));
  effective[ORGANIZATION_OVERRIDE_KEY] = {
    organizationId, overrideId: record?.id ?? null, updatedAt: record?.updatedAt ?? null,
    capturedAt: new Date().toISOString(), override,
    dimensions: preview.dimensions,
    itemCount: Object.values(override).reduce((sum: number, items) => sum + Object.keys(items ?? {}).length, 0),
  };
  return { scenarioSnapshot: effective, evaluationHarnessSnapshot: effective.evaluationHarness ?? null,
    scenarioVersionId: version?.id ?? null };
}
