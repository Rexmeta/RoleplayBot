import { storage } from "../storage";
import {
  resolvePersonaImages,
  mergeCompanyAndOrganizationPersonaImageSettings,
  type OrganizationPersonaImageSettingsData,
  type PersonaImagesConfig,
} from "../../shared/personaImageTemplates";

export interface PersonaImageRuntimeContext {
  language?: string | null;
  organizationId?: string | null;
  /** Used only when there is no organization; an organization's company is resolved server-side. */
  companyId?: string | null;
}

export interface PersonaImageResolverCache {
  mbtiPersonas: Map<string, { images?: PersonaImagesConfig | null } | null>;
  orgSettings: Map<string, OrganizationPersonaImageSettingsData | null>;
  companySettings: Map<string, OrganizationPersonaImageSettingsData | null>;
}

export function createPersonaImageResolverCache(): PersonaImageResolverCache {
  return {
    mbtiPersonas: new Map(),
    orgSettings: new Map(),
    companySettings: new Map(),
  };
}

const CONVENTION_PORTRAIT_REGEX =
  /^\/?personas\/[^/]+\/(?:templates\/[^/]+\/|org\/[^/]+\/|company\/[^/]+\/)?(?:male|female)\/[^/?#]+$/i;

export function isConventionPersonaPortrait(imagePath: unknown): boolean {
  if (!imagePath || typeof imagePath !== "string" || !imagePath.trim()) return true;
  return CONVENTION_PORTRAIT_REGEX.test(imagePath.trim());
}

export function extractMbtiPersonaId(persona: Record<string, any> | null | undefined): string | null {
  if (!persona) return null;
  if (typeof persona.personaRef === "string" && persona.personaRef.trim()) {
    return persona.personaRef.trim().replace(/\.json$/i, "").toLowerCase();
  }
  if (typeof persona.mbti === "string" && persona.mbti.trim()) {
    return persona.mbti.trim().toLowerCase();
  }
  return null;
}

async function getCachedMbtiPersona(
  mbtiId: string,
  cache: PersonaImageResolverCache,
): Promise<{ images?: PersonaImagesConfig | null } | null> {
  if (cache.mbtiPersonas.has(mbtiId)) {
    return cache.mbtiPersonas.get(mbtiId) ?? null;
  }
  try {
    const found = await storage.getMbtiPersona(mbtiId);
    const value = found ? { images: (found as any).images ?? null } : null;
    cache.mbtiPersonas.set(mbtiId, value);
    return value;
  } catch {
    cache.mbtiPersonas.set(mbtiId, null);
    return null;
  }
}

async function getCachedOrgSettings(
  organizationId: string,
  cache: PersonaImageResolverCache,
): Promise<OrganizationPersonaImageSettingsData | null> {
  if (cache.orgSettings.has(organizationId)) {
    return cache.orgSettings.get(organizationId) ?? null;
  }
  try {
    const found = await storage.getOrganizationPersonaImageSettings(organizationId);
    const value: OrganizationPersonaImageSettingsData | null = found
      ? {
          defaultTemplateKey: found.defaultTemplateKey,
          languageTemplateMap: found.languageTemplateMap,
          personaOverrides: found.personaOverrides,
        }
      : null;
    cache.orgSettings.set(organizationId, value);
    return value;
  } catch {
    cache.orgSettings.set(organizationId, null);
    return null;
  }
}

async function getCachedCompanySettings(
  companyId: string,
  cache: PersonaImageResolverCache,
): Promise<OrganizationPersonaImageSettingsData | null> {
  if (cache.companySettings.has(companyId)) {
    return cache.companySettings.get(companyId) ?? null;
  }
  try {
    const found = await storage.getCompanyPersonaImageSettings(companyId);
    const value: OrganizationPersonaImageSettingsData | null = found
      ? {
          defaultTemplateKey: found.defaultTemplateKey,
          languageTemplateMap: found.languageTemplateMap,
          personaOverrides: found.personaOverrides,
        }
      : null;
    cache.companySettings.set(companyId, value);
    return value;
  } catch {
    cache.companySettings.set(companyId, null);
    return null;
  }
}

async function getEffectiveImageSettings(
  context: PersonaImageRuntimeContext,
  cache: PersonaImageResolverCache,
): Promise<OrganizationPersonaImageSettingsData | null> {
  let organizationSettings: OrganizationPersonaImageSettingsData | null = null;
  let companyId = context.organizationId ? null : context.companyId ?? null;

  if (context.organizationId) {
    organizationSettings = await getCachedOrgSettings(context.organizationId, cache);
    try {
      const organization = await storage.getOrganization(context.organizationId);
      companyId = organization?.companyId ?? null;
    } catch {
      // Organization-owned settings remain usable if the hierarchy lookup fails.
    }
  }

  const companySettings = companyId
    ? await getCachedCompanySettings(companyId, cache)
    : null;
  return mergeCompanyAndOrganizationPersonaImageSettings(companySettings, organizationSettings);
}

/**
 * Resolves a single scenario persona's `image`, `expressions`, and `imageTemplateKey`
 * according to user language and organization template/override settings.
 */
export async function resolvePersonaForRuntime<T extends Record<string, any>>(
  persona: T,
  context: PersonaImageRuntimeContext,
  cache: PersonaImageResolverCache = createPersonaImageResolverCache(),
): Promise<T> {
  if (!persona || typeof persona !== "object") return persona;

  const mbtiId = extractMbtiPersonaId(persona);
  if (!mbtiId) return persona;

  const [mbtiPersona, orgSettings] = await Promise.all([
    getCachedMbtiPersona(mbtiId, cache),
    getEffectiveImageSettings(context, cache),
  ]);

  if (!mbtiPersona?.images && !orgSettings?.personaOverrides?.[mbtiId]) {
    return persona;
  }

  const resolved = resolvePersonaImages({
    personaId: mbtiId,
    images: mbtiPersona?.images ?? null,
    gender: persona.gender,
    language: context.language,
    orgSettings,
  });

  const hasNonDefaultResolution = resolved.source !== "default";
  const shouldReplaceImage =
    Boolean(resolved.baseImage) &&
    (hasNonDefaultResolution || isConventionPersonaPortrait(persona.image));

  const nextExpressions =
    Object.keys(resolved.expressions).length > 0
      ? resolved.expressions
      : persona.expressions;

  return {
    ...persona,
    ...(shouldReplaceImage ? { image: resolved.baseImage } : {}),
    ...(nextExpressions ? { expressions: nextExpressions } : {}),
    imageTemplateKey: resolved.resolvedTemplateKey,
  };
}

/** 로컬(시나리오 원본) 언어가 아닌 언어에서는 영어 이름을 표시한다. */
export function applyPersonaDisplayName<T extends Record<string, any>>(
  persona: T,
  language?: string | null,
  sourceLocale?: string | null,
): T {
  if (!persona || typeof persona !== "object") return persona;
  const nameEn = typeof persona.nameEn === "string" ? persona.nameEn.trim() : "";
  const lang = (language || "ko").toLowerCase().split(/[-_]/)[0];
  const local = (sourceLocale || "ko").toLowerCase().split(/[-_]/)[0];
  if (!nameEn || lang === local || nameEn === persona.name) return persona;
  return { ...persona, name: nameEn, localName: persona.localName ?? persona.name };
}

export async function resolveScenarioPersonasForRuntime<T extends Record<string, any>>(
  scenario: T,
  context: PersonaImageRuntimeContext,
  cache: PersonaImageResolverCache = createPersonaImageResolverCache(),
): Promise<T> {
  if (!scenario || !Array.isArray(scenario.personas) || scenario.personas.length === 0) {
    return scenario;
  }

  const resolvedPersonas = await Promise.all(
    scenario.personas.map(async (persona: Record<string, any>) =>
      applyPersonaDisplayName(
        await resolvePersonaForRuntime(persona, context, cache),
        context.language,
        (scenario as any).sourceLocale,
      ),
    ),
  );

  return {
    ...scenario,
    personas: resolvedPersonas,
  };
}

export async function resolveScenariosPersonasForRuntime<T extends Record<string, any>>(
  scenarios: T[],
  context: PersonaImageRuntimeContext,
): Promise<T[]> {
  if (!Array.isArray(scenarios) || scenarios.length === 0) return scenarios;
  const cache = createPersonaImageResolverCache();
  return Promise.all(
    scenarios.map((scenario) => resolveScenarioPersonasForRuntime(scenario, context, cache)),
  );
}
