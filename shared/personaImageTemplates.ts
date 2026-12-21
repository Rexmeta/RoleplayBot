import { z } from "zod";

/**
 * Built-in language / region persona image template keys.
 * Custom template keys (e.g. "en-gb", "apac", "latam") are also accepted as lowercase slugs.
 */
export const BUILTIN_PERSONA_IMAGE_TEMPLATE_KEYS = ["ko", "en", "ja", "zh"] as const;
export type BuiltinPersonaImageTemplateKey = (typeof BUILTIN_PERSONA_IMAGE_TEMPLATE_KEYS)[number];
export type PersonaImageTemplateKey = BuiltinPersonaImageTemplateKey | (string & {});

export const TEMPLATE_KEY_REGEX = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export const PERSONA_EMOTION_KO_TO_EN: Record<string, string> = {
  "중립": "neutral",
  "기쁨": "joy",
  "슬픔": "sad",
  "분노": "angry",
  "놀람": "surprise",
  "호기심": "curious",
  "불안": "anxious",
  "단호": "determined",
  "실망": "disappointed",
  "당혹": "confused",
};

export const PERSONA_EMOTION_EN_TO_KO: Record<string, string> = Object.fromEntries(
  Object.entries(PERSONA_EMOTION_KO_TO_EN).map(([ko, en]) => [en, ko]),
);

export const PERSONA_EMOTION_KO_KEYS = Object.keys(PERSONA_EMOTION_KO_TO_EN);
export const PERSONA_EMOTION_EN_KEYS = Object.values(PERSONA_EMOTION_KO_TO_EN);

export interface PersonaImageTemplateMetadata {
  key: BuiltinPersonaImageTemplateKey;
  languageCode: BuiltinPersonaImageTemplateKey;
  labelKo: string;
  labelEn: string;
  descriptionKo: string;
  descriptionEn: string;
  /** Prompt fragment describing regional/cultural appearance for AI image generation */
  defaultPromptHint: string;
  /** Whether this template uses rotating multi-ethnic diversity presets across personas */
  diverseEthnicities: boolean;
}

export const BUILTIN_PERSONA_IMAGE_TEMPLATES: readonly PersonaImageTemplateMetadata[] = [
  {
    key: "ko",
    languageCode: "ko",
    labelKo: "한국어 (대한민국)",
    labelEn: "Korean (South Korea)",
    descriptionKo: "한국 비즈니스 환경에 자연스러운 한국인 페르소나 이미지 세트입니다.",
    descriptionEn: "Korean business professional portraits tailored for Korean workplace scenarios.",
    defaultPromptHint: "Korean business professional, natural Korean appearance, contemporary Seoul corporate office style",
    diverseEthnicities: false,
  },
  {
    key: "en",
    languageCode: "en",
    labelKo: "영어 (미국)",
    labelEn: "English (United States)",
    descriptionKo: "미국 직장 환경과 미국 내 다양한 배경을 반영한 영어 페르소나 이미지 세트입니다.",
    descriptionEn: "Diverse U.S. workplace portraits for English-language personas.",
    defaultPromptHint: "U.S.-based business professional in a contemporary American workplace, authentic U.S. office environment",
    diverseEthnicities: true,
  },
  {
    key: "ja",
    languageCode: "ja",
    labelKo: "일본어 (일본)",
    labelEn: "Japanese (Japan)",
    descriptionKo: "일본 비즈니스 환경에 자연스러운 일본인 페르소나 이미지 세트입니다.",
    descriptionEn: "Japanese business professional portraits tailored for Japanese workplace scenarios.",
    defaultPromptHint: "Japanese business professional, natural Japanese appearance, contemporary Tokyo corporate office style",
    diverseEthnicities: false,
  },
  {
    key: "zh",
    languageCode: "zh",
    labelKo: "중국어 (중화권)",
    labelEn: "Chinese (Greater China)",
    descriptionKo: "중화권 비즈니스 환경에 자연스러운 중국인 페르소나 이미지 세트입니다.",
    descriptionEn: "Chinese business professional portraits tailored for Chinese workplace scenarios.",
    defaultPromptHint: "Chinese business professional, natural East Asian Chinese appearance, modern corporate office style",
    diverseEthnicities: false,
  },
] as const;

export interface DiversityPreset {
  id: string;
  labelKo: string;
  labelEn: string;
  promptHint: string;
}

/**
 * Diverse U.S. workplace appearance presets used automatically when generating
 * English ("en") persona portraits.
 */
export const ENGLISH_DIVERSITY_PRESETS: readonly DiversityPreset[] = [
  {
    id: "black_professional",
    labelKo: "흑인 / 아프리카계 미국인",
    labelEn: "Black / African American",
    promptHint: "Black American business professional, natural hair and authentic features",
  },
  {
    id: "white_european",
    labelKo: "백인 / 유럽계 미국인",
    labelEn: "White / European American",
    promptHint: "White American business professional of European heritage, natural authentic features",
  },
  {
    id: "hispanic_latino",
    labelKo: "히스패닉 / 라틴계 미국인",
    labelEn: "Hispanic / Latino American",
    promptHint: "Hispanic or Latino American business professional, warm authentic features",
  },
  {
    id: "south_asian",
    labelKo: "남아시아계 미국인",
    labelEn: "South Asian American",
    promptHint: "South Asian American business professional, natural authentic features",
  },
  {
    id: "east_asian_global",
    labelKo: "동아시아계 미국인",
    labelEn: "East Asian American",
    promptHint: "Asian-American business professional of East Asian heritage, natural authentic features",
  },
  {
    id: "middle_eastern",
    labelKo: "중동 / 북아프리카계 미국인",
    labelEn: "Middle Eastern / North African American",
    promptHint: "Middle Eastern or North African American business professional, natural authentic features",
  },
] as const;

export function getBuiltinTemplateMeta(templateKey?: string | null): PersonaImageTemplateMetadata | undefined {
  if (!templateKey) return undefined;
  const normalized = normalizeTemplateKey(templateKey);
  if (!normalized) return undefined;
  return BUILTIN_PERSONA_IMAGE_TEMPLATES.find((t) => t.key === normalized);
}

export function normalizeTemplateKey(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === "default") return null;
  if (!TEMPLATE_KEY_REGEX.test(trimmed)) return null;
  return trimmed;
}

/**
 * Deterministically picks a diversity preset for a given persona + gender so
 * generating English portraits across the MBTI roster produces balanced representation.
 */
export function getDeterministicDiversityPreset(personaId: string, gender: string = "male"): DiversityPreset {
  const input = `${personaId.toLowerCase()}:${gender.toLowerCase()}`;
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return ENGLISH_DIVERSITY_PRESETS[hash % ENGLISH_DIVERSITY_PRESETS.length];
}

/**
 * Builds the appearance / regional prompt fragment for AI persona image generation.
 */
export function resolveTemplatePromptHint(options: {
  templateKey?: string | null;
  personaId: string;
  gender: string;
  appearanceHint?: string | null;
}): string {
  const explicitHint = options.appearanceHint?.trim();
  if (explicitHint) return explicitHint;

  const meta = getBuiltinTemplateMeta(options.templateKey);
  if (!meta) return "";

  if (meta.diverseEthnicities) {
    const preset = getDeterministicDiversityPreset(options.personaId, options.gender);
    return `${preset.promptHint}, ${meta.defaultPromptHint}`;
  }
  return meta.defaultPromptHint;
}

// ---------------------------------------------------------------------------
// Data shapes & Zod schemas
// ---------------------------------------------------------------------------

export type PersonaGenderedExpressions = {
  expressions?: Record<string, string>;
};

export type PersonaImageVariant = {
  base?: string;
  style?: string;
  appearanceHint?: string;
  male?: PersonaGenderedExpressions;
  female?: PersonaGenderedExpressions;
};

export type PersonaImagesConfig = {
  base?: string;
  style?: string;
  male?: PersonaGenderedExpressions;
  female?: PersonaGenderedExpressions;
  /** Legacy flat expression map sometimes present on older records */
  expressions?: Record<string, string>;
  /** Language / region template variants keyed by templateKey (e.g. 'ko', 'en', 'ja', 'zh') */
  variants?: Record<string, PersonaImageVariant>;
};

export type OrgPersonaImageOverride = {
  /** Use one of the persona's built-in or custom template variants */
  templateKey?: string | null;
  /** Directly override base / expression image paths for this organization */
  customImages?: PersonaImageVariant | null;
};

export type OrganizationPersonaImageSettingsData = {
  defaultTemplateKey?: string | null;
  languageTemplateMap?: Record<string, string> | null;
  personaOverrides?: Record<string, OrgPersonaImageOverride> | null;
};

/**
 * Company settings are the baseline for every child organization. Explicit
 * organization values replace company values, while omitted fields continue
 * to inherit. Persona-level image maps merge by gender and expression.
 */
export function mergeCompanyAndOrganizationPersonaImageSettings(
  company?: OrganizationPersonaImageSettingsData | null,
  organization?: OrganizationPersonaImageSettingsData | null,
): OrganizationPersonaImageSettingsData | null {
  if (!company) return organization ?? null;
  if (!organization) return company;

  const personaIds = Array.from(new Set([
    ...Object.keys(company.personaOverrides ?? {}),
    ...Object.keys(organization.personaOverrides ?? {}),
  ]));
  const personaOverrides: Record<string, OrgPersonaImageOverride> = {};

  for (const personaId of personaIds) {
    const companyOverride = company.personaOverrides?.[personaId];
    const organizationOverride = organization.personaOverrides?.[personaId];
    const companyImages = companyOverride?.customImages ?? undefined;
    const organizationImages = organizationOverride?.customImages ?? undefined;
    const mergeGenderImages = (
      companyGender?: PersonaGenderedExpressions,
      organizationGender?: PersonaGenderedExpressions,
    ) => {
      if (!companyGender && !organizationGender) return undefined;
      return {
        ...(companyGender ?? {}),
        ...(organizationGender ?? {}),
        expressions: {
          ...(companyGender?.expressions ?? {}),
          ...(organizationGender?.expressions ?? {}),
        },
      };
    };
    const customImages = companyImages || organizationImages
      ? {
          ...(companyImages ?? {}),
          ...(organizationImages ?? {}),
          male: mergeGenderImages(companyImages?.male, organizationImages?.male),
          female: mergeGenderImages(companyImages?.female, organizationImages?.female),
        }
      : undefined;

    personaOverrides[personaId] = {
      ...(companyOverride ?? {}),
      ...(organizationOverride ?? {}),
      ...(organizationOverride?.templateKey
        ? { templateKey: organizationOverride.templateKey }
        : companyOverride?.templateKey
          ? { templateKey: companyOverride.templateKey }
          : {}),
      ...(customImages ? { customImages } : {}),
    };
  }

  return {
    defaultTemplateKey: organization.defaultTemplateKey ?? company.defaultTemplateKey ?? null,
    languageTemplateMap: {
      ...(company.languageTemplateMap ?? {}),
      ...(organization.languageTemplateMap ?? {}),
    },
    personaOverrides,
  };
}

const safeStringRecordSchema = z.record(z.string(), z.string().max(1024));

export const personaGenderedExpressionsSchema = z.object({
  expressions: safeStringRecordSchema.optional(),
});

export const personaImageVariantSchema = z.object({
  base: z.string().max(1024).optional(),
  style: z.string().max(500).optional(),
  appearanceHint: z.string().max(500).optional(),
  male: personaGenderedExpressionsSchema.optional(),
  female: personaGenderedExpressionsSchema.optional(),
});

export const orgPersonaImageOverrideSchema = z.object({
  templateKey: z
    .string()
    .trim()
    .regex(TEMPLATE_KEY_REGEX, "Invalid template key")
    .nullable()
    .optional(),
  customImages: personaImageVariantSchema.nullable().optional(),
});

export const organizationPersonaImageSettingsInputSchema = z.object({
  defaultTemplateKey: z
    .string()
    .trim()
    .regex(TEMPLATE_KEY_REGEX, "Invalid template key")
    .nullable()
    .optional(),
  languageTemplateMap: z
    .record(
      z.string().trim().min(2).max(16),
      z.string().trim().regex(TEMPLATE_KEY_REGEX, "Invalid template key"),
    )
    .optional()
    .default({}),
  personaOverrides: z
    .record(z.string().trim().min(1).max(128), orgPersonaImageOverrideSchema)
    .optional()
    .default({}),
});

export type OrganizationPersonaImageSettingsInput = z.infer<
  typeof organizationPersonaImageSettingsInputSchema
>;

// ---------------------------------------------------------------------------
// Runtime Image Resolution
// ---------------------------------------------------------------------------

export type ResolvedPersonaImageSource =
  | "org_custom"
  | "org_persona_template"
  | "org_template"
  | "language_template"
  | "default";

export interface ResolvedPersonaImages {
  baseImage: string | null;
  /** English-keyed emotion map (neutral, joy, sad, ...) ready for client AvatarRenderer / useEmotionState */
  expressions: Record<string, string>;
  resolvedTemplateKey: string;
  source: ResolvedPersonaImageSource;
}

function cleanNonEmpty(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Extracts English-keyed expressions from a variant or root images object for a specific gender.
 * Accepts both Korean emotion keys ("중립", "기쁨", ...) and English keys ("neutral", "joy", ...).
 */
export function extractGenderExpressionsEn(
  source: PersonaImageVariant | PersonaImagesConfig | null | undefined,
  gender: "male" | "female",
): { base: string | null; expressions: Record<string, string> } {
  if (!source) return { base: null, expressions: {} };

  const otherGender: "male" | "female" = gender === "male" ? "female" : "male";
  const expressions: Record<string, string> = {};
  const genderMap = source[gender]?.expressions;
  const legacyFlatMap = "expressions" in source ? source.expressions : undefined;

  const collect = (raw?: Record<string, string>) => {
    if (!raw || typeof raw !== "object") return;
    for (const [k, v] of Object.entries(raw)) {
      const cleaned = cleanNonEmpty(v);
      if (!cleaned) continue;
      const enKey = PERSONA_EMOTION_KO_TO_EN[k] || (PERSONA_EMOTION_EN_TO_KO[k] ? k : null);
      if (enKey && !expressions[enKey]) {
        expressions[enKey] = cleaned;
      }
    }
  };

  collect(genderMap);
  collect(legacyFlatMap);

  const rawBase = cleanNonEmpty(source.base);
  const otherGenderHasImages = Object.values(source[otherGender]?.expressions ?? {}).some((v) => Boolean(cleanNonEmpty(v)));
  const baseBelongsToOtherGender =
    Boolean(rawBase) &&
    (new RegExp(`/(?:${otherGender})/`, "i").test(rawBase!) || (otherGenderHasImages && Object.keys(expressions).length === 0));

  const usableBase = baseBelongsToOtherGender ? null : rawBase;
  const base =
    expressions.neutral ||
    usableBase ||
    Object.values(expressions)[0] ||
    null;

  if (base && !expressions.neutral) {
    expressions.neutral = base;
  }

  return { base, expressions };
}

function normalizeLanguageKey(language?: string | null): string {
  if (!language || typeof language !== "string") return "ko";
  const short = language.trim().toLowerCase().split(/[-_]/)[0];
  return short || "ko";
}

/**
 * Resolves the effective base portrait and full 10-emotion expression map for a persona
 * given gender, user language, and optional organization settings.
 *
 * Precedence (highest to lowest):
 * 1. Organization per-persona customImages
 * 2. Organization per-persona templateKey variant
 * 3. Organization languageTemplateMap[language] or organization defaultTemplateKey variant
 * 4. User language template variant (e.g. 'en', 'ja', 'zh', 'ko')
 * 5. Default / legacy persona images (backward-compatible Korean baseline)
 */
export function resolvePersonaImages(params: {
  personaId: string;
  images?: PersonaImagesConfig | null;
  gender?: string | null;
  language?: string | null;
  orgSettings?: OrganizationPersonaImageSettingsData | null;
}): ResolvedPersonaImages {
  const gender: "male" | "female" = params.gender === "female" ? "female" : "male";
  const lang = normalizeLanguageKey(params.language);
  const images = params.images ?? null;
  const variants = images?.variants ?? {};
  const orgSettings = params.orgSettings ?? null;
  const personaOverride = orgSettings?.personaOverrides?.[params.personaId]
    ?? orgSettings?.personaOverrides?.[params.personaId.toLowerCase()]
    ?? null;

  type CandidateLayer = {
    source: ResolvedPersonaImageSource;
    templateKey: string;
    data: PersonaImageVariant | PersonaImagesConfig | null | undefined;
  };

  const layers: CandidateLayer[] = [];

  // 1. Org per-persona custom uploaded/specified images
  if (personaOverride?.customImages) {
    layers.push({
      source: "org_custom",
      templateKey: "org-custom",
      data: personaOverride.customImages,
    });
  }

  // 2. Org per-persona templateKey override
  const orgPersonaTemplateKey = normalizeTemplateKey(personaOverride?.templateKey);
  if (orgPersonaTemplateKey && variants[orgPersonaTemplateKey]) {
    layers.push({
      source: "org_persona_template",
      templateKey: orgPersonaTemplateKey,
      data: variants[orgPersonaTemplateKey],
    });
  }

  // 3. Org language-mapped template or org default template
  const orgMappedTemplateKey = normalizeTemplateKey(
    orgSettings?.languageTemplateMap?.[lang] ?? orgSettings?.defaultTemplateKey,
  );
  if (orgMappedTemplateKey && orgMappedTemplateKey !== orgPersonaTemplateKey && variants[orgMappedTemplateKey]) {
    layers.push({
      source: "org_template",
      templateKey: orgMappedTemplateKey,
      data: variants[orgMappedTemplateKey],
    });
  }

  // 4. User language template variant
  if (variants[lang] && lang !== orgPersonaTemplateKey && lang !== orgMappedTemplateKey) {
    layers.push({
      source: "language_template",
      templateKey: lang,
      data: variants[lang],
    });
  }

  // 5. Default / legacy persona images (serves as Korean / fallback baseline)
  layers.push({
    source: "default",
    templateKey: "default",
    data: images,
  });

  let primaryBase: string | null = null;
  let primarySource: ResolvedPersonaImageSource = "default";
  let primaryTemplateKey = "default";
  const mergedExpressions: Record<string, string> = {};

  for (const layer of layers) {
    const extracted = extractGenderExpressionsEn(layer.data, gender);
    const hasAny = Boolean(extracted.base) || Object.keys(extracted.expressions).length > 0;
    if (!hasAny) continue;

    if (!primaryBase && extracted.base) {
      primaryBase = extracted.base;
      primarySource = layer.source;
      primaryTemplateKey = layer.templateKey;
    }

    for (const [emotionEn, url] of Object.entries(extracted.expressions)) {
      if (!mergedExpressions[emotionEn]) {
        mergedExpressions[emotionEn] = url;
      }
    }
  }

  if (primaryBase && !mergedExpressions.neutral) {
    mergedExpressions.neutral = primaryBase;
  }

  return {
    baseImage: primaryBase,
    expressions: mergedExpressions,
    resolvedTemplateKey: primaryTemplateKey,
    source: primarySource,
  };
}

/**
 * Counts how many of the 10 standard expressions are populated for a given variant & gender.
 */
export function countVariantExpressions(
  variant: PersonaImageVariant | PersonaImagesConfig | null | undefined,
  gender: "male" | "female",
): number {
  const { expressions } = extractGenderExpressionsEn(variant, gender);
  return PERSONA_EMOTION_EN_KEYS.filter((k) => Boolean(expressions[k])).length;
}

// ---------------------------------------------------------------------------
// Bulk Persona Template Image Generation Helpers
// ---------------------------------------------------------------------------

export const BULK_IMAGE_TEMPLATE_KEYS = ["en", "ja", "zh"] as const;
export type BulkImageTemplateKey = (typeof BULK_IMAGE_TEMPLATE_KEYS)[number];

export const NON_NEUTRAL_PERSONA_EMOTIONS_KO: readonly string[] = PERSONA_EMOTION_KO_KEYS.filter(
  (k) => k !== "중립",
);

export const PERSONA_BULK_GENDER_OPTIONS = ["male", "female", "both"] as const;
export type PersonaBulkGenderOption = (typeof PERSONA_BULK_GENDER_OPTIONS)[number];

/** Published Gemini 2.5 Flash Image per-image estimate (USD) */
export const ESTIMATED_IMAGE_COST_USD = 0.039;

export function expandBulkGenderOption(option: PersonaBulkGenderOption): Array<"male" | "female"> {
  if (option === "both") return ["male", "female"];
  return [option];
}

export function estimateBulkImageCostUsd(
  imageCount: number,
  unitCostUsd: number = ESTIMATED_IMAGE_COST_USD,
): number {
  if (!Number.isFinite(imageCount) || imageCount <= 0) return 0;
  return Math.round(imageCount * unitCostUsd * 10000) / 10000;
}

export interface BulkPersonaTarget {
  personaId: string;
  gender: "male" | "female";
}

export interface PersonaTemplateMissingItem {
  key: string;
  personaId: string;
  mbti: string;
  gender: "male" | "female";
  templateKey: BulkImageTemplateKey;
  hasBase: boolean;
  missingEmotionsKo: string[];
  existingCount: number;
  missingImageCount: number;
  isComplete: boolean;
  diversityPresetLabelKo?: string;
}

export interface BulkPersonaTemplatePlan {
  templateKey: BulkImageTemplateKey;
  genderOption: PersonaBulkGenderOption;
  regenerateAll: boolean;
  totalPersonaGenderPairs: number;
  alreadyCompleteCount: number;
  pendingItems: PersonaTemplateMissingItem[];
  totalImagesToGenerate: number;
  estimatedCostPerImageUsd: number;
  totalEstimatedCostUsd: number;
}

export interface PersonaForBulkPlan {
  id: string;
  mbti?: string | null;
  images?: PersonaImagesConfig | null;
}

/**
 * Inspects a single persona + template + gender and returns what base/expression
 * images are still missing out of the 10 standard slots.
 */
export function inspectPersonaTemplateMissing(params: {
  personaId: string;
  mbti?: string | null;
  images?: PersonaImagesConfig | null;
  templateKey: BulkImageTemplateKey;
  gender: "male" | "female";
}): PersonaTemplateMissingItem {
  const variant = params.images?.variants?.[params.templateKey];
  const { expressions } = extractGenderExpressionsEn(variant, params.gender);
  const hasBase = Boolean(expressions.neutral);
  const missingEmotionsKo = NON_NEUTRAL_PERSONA_EMOTIONS_KO.filter(
    (ko) => !expressions[PERSONA_EMOTION_KO_TO_EN[ko]],
  );
  const existingCount = PERSONA_EMOTION_EN_KEYS.filter((en) => Boolean(expressions[en])).length;
  const missingImageCount = (hasBase ? 0 : 1) + missingEmotionsKo.length;
  const meta = getBuiltinTemplateMeta(params.templateKey);
  const diversityPresetLabelKo = meta?.diverseEthnicities
    ? getDeterministicDiversityPreset(params.personaId, params.gender).labelKo
    : undefined;

  return {
    key: `${params.personaId}:${params.gender}`,
    personaId: params.personaId,
    mbti: (params.mbti || params.personaId).toUpperCase(),
    gender: params.gender,
    templateKey: params.templateKey,
    hasBase,
    missingEmotionsKo,
    existingCount,
    missingImageCount,
    isComplete: missingImageCount === 0,
    diversityPresetLabelKo,
  };
}

/**
 * Builds an ungenerated-only bulk image generation plan across personas.
 * If `targets` is provided (e.g. when retrying failed items), only those persona+gender pairs are considered.
 */
export function buildBulkTemplatePlan(params: {
  personas: readonly PersonaForBulkPlan[];
  templateKey: BulkImageTemplateKey;
  genderOption: PersonaBulkGenderOption;
  targets?: readonly BulkPersonaTarget[] | null;
  unitCostUsd?: number;
  regenerateAll?: boolean;
}): BulkPersonaTemplatePlan {
  const genders = expandBulkGenderOption(params.genderOption);
  const regenerateAll = params.regenerateAll === true;
  const targetSet = params.targets && params.targets.length > 0
    ? new Set(params.targets.map((t) => `${t.personaId}:${t.gender}`))
    : null;
  const unitCostUsd = params.unitCostUsd ?? ESTIMATED_IMAGE_COST_USD;

  let totalPersonaGenderPairs = 0;
  let alreadyCompleteCount = 0;
  const pendingItems: PersonaTemplateMissingItem[] = [];

  for (const persona of params.personas) {
    if (!persona?.id) continue;
    for (const gender of genders) {
      const pairKey = `${persona.id}:${gender}`;
      if (targetSet && !targetSet.has(pairKey)) continue;
      totalPersonaGenderPairs += 1;

      const item = inspectPersonaTemplateMissing({
        personaId: persona.id,
        mbti: persona.mbti,
        images: persona.images,
        templateKey: params.templateKey,
        gender,
      });

      if (regenerateAll) {
        const variant = persona.images?.variants?.[params.templateKey];
        const { expressions } = extractGenderExpressionsEn(variant, gender);
        pendingItems.push({
          ...item,
          hasBase: false,
          missingEmotionsKo: [...NON_NEUTRAL_PERSONA_EMOTIONS_KO],
          existingCount: PERSONA_EMOTION_EN_KEYS.filter((key) => Boolean(expressions[key])).length,
          missingImageCount: PERSONA_EMOTION_KO_KEYS.length,
          isComplete: false,
        });
      } else if (item.isComplete) {
        alreadyCompleteCount += 1;
      } else {
        pendingItems.push(item);
      }
    }
  }

  const totalImagesToGenerate = pendingItems.reduce((sum, item) => sum + item.missingImageCount, 0);

  return {
    templateKey: params.templateKey,
    genderOption: params.genderOption,
    regenerateAll,
    totalPersonaGenderPairs,
    alreadyCompleteCount,
    pendingItems,
    totalImagesToGenerate,
    estimatedCostPerImageUsd: unitCostUsd,
    totalEstimatedCostUsd: estimateBulkImageCostUsd(totalImagesToGenerate, unitCostUsd),
  };
}

/**
 * Immutably merges generated base/expression storage paths into `images.variants[templateKey][gender]`
 * without modifying other genders, other templates, or default baseline images.
 */
export function mergePersonaVariantImages(
  existingImages: PersonaImagesConfig | null | undefined,
  templateKey: string,
  gender: "male" | "female",
  updates: {
    base?: string;
    expressions?: Record<string, string>;
    appearanceHint?: string;
    replaceGender?: boolean;
  },
): PersonaImagesConfig {
  const baseConfig: PersonaImagesConfig = existingImages ? { ...existingImages } : {};
  const existingVariants = baseConfig.variants ? { ...baseConfig.variants } : {};
  const currentVariant: PersonaImageVariant = existingVariants[templateKey]
    ? { ...existingVariants[templateKey] }
    : {};
  const currentGenderExpressions: Record<string, string> = updates.replaceGender
    ? {}
    : { ...(currentVariant[gender]?.expressions ?? {}) };

  if (updates.base) {
    currentGenderExpressions["중립"] = updates.base;
  }
  if (updates.expressions) {
    for (const [emotionKey, storagePath] of Object.entries(updates.expressions)) {
      if (storagePath) {
        currentGenderExpressions[emotionKey] = storagePath;
      }
    }
  }

  const nextVariant: PersonaImageVariant = {
    ...currentVariant,
    ...(updates.base ? { base: updates.base } : {}),
    ...(updates.appearanceHint && !currentVariant.appearanceHint
      ? { appearanceHint: updates.appearanceHint }
      : {}),
    [gender]: {
      expressions: currentGenderExpressions,
    },
  };

  return {
    ...baseConfig,
    variants: {
      ...existingVariants,
      [templateKey]: nextVariant,
    },
  };
}

export const bulkPersonaTargetSchema = z.object({
  personaId: z.string().trim().min(1).max(128),
  gender: z.enum(["male", "female"]),
});

const bulkPersonaTemplateRequestSchema = z.object({
  templateKey: z.enum(BULK_IMAGE_TEMPLATE_KEYS),
  gender: z.enum(PERSONA_BULK_GENDER_OPTIONS),
  targets: z.array(bulkPersonaTargetSchema).max(128).optional(),
  regenerateAll: z.boolean().optional(),
});

const regenerateAllOnlyForEnglish = (input: { templateKey: string; regenerateAll?: boolean }) =>
  !input.regenerateAll || input.templateKey === "en";

export const bulkPersonaTemplatePlanRequestSchema = bulkPersonaTemplateRequestSchema.refine(
  regenerateAllOnlyForEnglish,
  { message: "전체 재생성은 영어(미국) 템플릿에서만 사용할 수 있습니다." },
);

export const bulkPersonaTemplateStartRequestSchema = bulkPersonaTemplateRequestSchema.extend({
  confirmed: z.literal(true, {
    message: "유료 AI 이미지 생성 전 확인이 필요합니다.",
  }),
}).refine(regenerateAllOnlyForEnglish, {
  message: "전체 재생성은 영어(미국) 템플릿에서만 사용할 수 있습니다.",
});
