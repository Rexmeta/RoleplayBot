import { describe, it, expect } from "vitest";
import {
  BUILTIN_PERSONA_IMAGE_TEMPLATES,
  ENGLISH_DIVERSITY_PRESETS,
  countVariantExpressions,
  getDeterministicDiversityPreset,
  mergeCompanyAndOrganizationPersonaImageSettings,
  normalizeTemplateKey,
  resolvePersonaImages,
  resolveTemplatePromptHint,
  type OrganizationPersonaImageSettingsData,
  type PersonaImagesConfig,
} from "../../shared/personaImageTemplates";
import { learnerPersona } from "../../server/services/learnerProjection";
import { MemPersonasStorage } from "../../server/storage/personas";

const sampleImages: PersonaImagesConfig = {
  base: "personas/estj/male/neutral.webp",
  style: "natural portrait",
  male: {
    expressions: {
      중립: "personas/estj/male/neutral.webp",
      기쁨: "personas/estj/male/joy.webp",
      슬픔: "personas/estj/male/sad.webp",
    },
  },
  female: {
    expressions: {
      중립: "personas/estj/female/neutral.webp",
      기쁨: "personas/estj/female/joy.webp",
    },
  },
  variants: {
    en: {
      base: "personas/estj/templates/en/male/neutral.webp",
      male: {
        expressions: {
          중립: "personas/estj/templates/en/male/neutral.webp",
          기쁨: "personas/estj/templates/en/male/joy.webp",
        },
      },
      female: {
        expressions: {
          중립: "personas/estj/templates/en/female/neutral.webp",
        },
      },
    },
    ja: {
      base: "personas/estj/templates/ja/male/neutral.webp",
      male: {
        expressions: {
          중립: "personas/estj/templates/ja/male/neutral.webp",
          기쁨: "personas/estj/templates/ja/male/joy.webp",
        },
      },
    },
  },
};

describe("personaImageTemplates", () => {
  it("provides ko, en, ja, zh built-in templates and English diversity presets", () => {
    expect(BUILTIN_PERSONA_IMAGE_TEMPLATES.map((t) => t.key)).toEqual(["ko", "en", "ja", "zh"]);
    expect(ENGLISH_DIVERSITY_PRESETS.length).toBeGreaterThanOrEqual(5);
  });

  it("normalizes template keys safely and rejects invalid paths", () => {
    expect(normalizeTemplateKey("EN")).toBe("en");
    expect(normalizeTemplateKey("default")).toBeNull();
    expect(normalizeTemplateKey("../etc")).toBeNull();
    expect(normalizeTemplateKey("en-us")).toBe("en-us");
  });

  it("falls back to default Korean baseline images when no template matches", () => {
    const resolved = resolvePersonaImages({
      personaId: "estj",
      images: sampleImages,
      gender: "male",
      language: "ko",
    });

    expect(resolved.source).toBe("default");
    expect(resolved.resolvedTemplateKey).toBe("default");
    expect(resolved.baseImage).toBe("personas/estj/male/neutral.webp");
    expect(resolved.expressions).toEqual({
      neutral: "personas/estj/male/neutral.webp",
      joy: "personas/estj/male/joy.webp",
      sad: "personas/estj/male/sad.webp",
    });
  });

  it("selects language template variant and falls back per missing expression slot", () => {
    const resolved = resolvePersonaImages({
      personaId: "estj",
      images: sampleImages,
      gender: "male",
      language: "en-US",
    });

    expect(resolved.source).toBe("language_template");
    expect(resolved.resolvedTemplateKey).toBe("en");
    expect(resolved.baseImage).toBe("personas/estj/templates/en/male/neutral.webp");
    expect(resolved.expressions.neutral).toBe("personas/estj/templates/en/male/neutral.webp");
    expect(resolved.expressions.joy).toBe("personas/estj/templates/en/male/joy.webp");
    // Missing 'sad' in English template falls back to default 'sad'
    expect(resolved.expressions.sad).toBe("personas/estj/male/sad.webp");
  });

  it("respects full precedence: org custom > org persona template > org language/default template > user language > default", () => {
    const orgPolicyOnly: OrganizationPersonaImageSettingsData = {
      defaultTemplateKey: "ja",
      languageTemplateMap: { ko: "en" },
      personaOverrides: {},
    };

    const byOrgLangMap = resolvePersonaImages({
      personaId: "estj",
      images: sampleImages,
      gender: "male",
      language: "ko",
      orgSettings: orgPolicyOnly,
    });
    expect(byOrgLangMap.source).toBe("org_template");
    expect(byOrgLangMap.resolvedTemplateKey).toBe("en");

    const byOrgDefault = resolvePersonaImages({
      personaId: "estj",
      images: sampleImages,
      gender: "male",
      language: "zh",
      orgSettings: orgPolicyOnly,
    });
    expect(byOrgDefault.source).toBe("org_template");
    expect(byOrgDefault.resolvedTemplateKey).toBe("ja");

    const withPersonaTemplate: OrganizationPersonaImageSettingsData = {
      ...orgPolicyOnly,
      personaOverrides: {
        estj: { templateKey: "ja" },
      },
    };
    const byPersonaTemplate = resolvePersonaImages({
      personaId: "estj",
      images: sampleImages,
      gender: "male",
      language: "ko",
      orgSettings: withPersonaTemplate,
    });
    expect(byPersonaTemplate.source).toBe("org_persona_template");
    expect(byPersonaTemplate.resolvedTemplateKey).toBe("ja");

    const withCustomUpload: OrganizationPersonaImageSettingsData = {
      ...orgPolicyOnly,
      personaOverrides: {
        estj: {
          templateKey: "ja",
          customImages: {
            base: "personas/estj/org/org-1/male/neutral.webp",
            male: {
              expressions: {
                중립: "personas/estj/org/org-1/male/neutral.webp",
              },
            },
          },
        },
      },
    };
    const byCustom = resolvePersonaImages({
      personaId: "estj",
      images: sampleImages,
      gender: "male",
      language: "ko",
      orgSettings: withCustomUpload,
    });
    expect(byCustom.source).toBe("org_custom");
    expect(byCustom.resolvedTemplateKey).toBe("org-custom");
    expect(byCustom.baseImage).toBe("personas/estj/org/org-1/male/neutral.webp");
    // Un-uploaded 'joy' falls back to org persona template ('ja')
    expect(byCustom.expressions.joy).toBe("personas/estj/templates/ja/male/joy.webp");
  });

  it("inherits company template defaults and merges explicit organization overrides", () => {
    const merged = mergeCompanyAndOrganizationPersonaImageSettings(
      {
        defaultTemplateKey: "en",
        languageTemplateMap: { ja: "ja" },
        personaOverrides: {
          estj: {
            templateKey: "en",
            customImages: {
              base: "personas/estj/company/company-1/male/neutral.webp",
              male: { expressions: { 중립: "personas/estj/company/company-1/male/neutral.webp", 기쁨: "company-joy.webp" } },
            },
          },
        },
      },
      {
        defaultTemplateKey: "zh",
        languageTemplateMap: { ko: "ko" },
        personaOverrides: {
          estj: {
            templateKey: "ja",
            customImages: {
              female: { expressions: { 중립: "organization-female-neutral.webp" } },
              male: { expressions: { 기쁨: "organization-joy.webp" } },
            },
          },
        },
      },
    );

    expect(merged?.defaultTemplateKey).toBe("zh");
    expect(merged?.languageTemplateMap).toEqual({ ja: "ja", ko: "ko" });
    expect(merged?.personaOverrides?.estj?.templateKey).toBe("ja");
    expect(merged?.personaOverrides?.estj?.customImages?.base).toBe(
      "personas/estj/company/company-1/male/neutral.webp",
    );
    expect(merged?.personaOverrides?.estj?.customImages?.male?.expressions).toEqual({
      중립: "personas/estj/company/company-1/male/neutral.webp",
      기쁨: "organization-joy.webp",
    });
    expect(merged?.personaOverrides?.estj?.customImages?.female?.expressions?.중립).toBe(
      "organization-female-neutral.webp",
    );
  });

  it("assigns diverse presets across personas for English template and honors explicit appearanceHint", () => {
    const presetIds = new Set(
      ["estj", "enfp", "intj", "isfj", "entp", "infp", "istp", "esfj"].map(
        (id) => getDeterministicDiversityPreset(id, "female").id,
      ),
    );
    expect(presetIds.size).toBeGreaterThan(2);

    const enPrompt = resolveTemplatePromptHint({
      templateKey: "en",
      personaId: "estj",
      gender: "male",
    });
    expect(enPrompt).toContain("contemporary American workplace");

    const koPrompt = resolveTemplatePromptHint({
      templateKey: "ko",
      personaId: "estj",
      gender: "male",
    });
    expect(koPrompt).toContain("Korean business professional");

    const customPrompt = resolveTemplatePromptHint({
      templateKey: "en",
      personaId: "estj",
      gender: "male",
      appearanceHint: "South Asian senior executive in London",
    });
    expect(customPrompt).toBe("South Asian senior executive in London");
  });

  it("counts populated expressions accurately", () => {
    expect(countVariantExpressions(sampleImages, "male")).toBe(3);
    expect(countVariantExpressions(sampleImages.variants?.en, "male")).toBe(2);
    expect(countVariantExpressions(sampleImages.variants?.ja, "female")).toBe(0);
  });

  it("preserves sanitized expressions and imageTemplateKey in learnerPersona projection", () => {
    const projected = learnerPersona({
      id: "actor-1",
      name: "Alex",
      image: "personas/estj/templates/en/male/neutral.webp",
      imageTemplateKey: "en",
      expressions: {
        neutral: "personas/estj/templates/en/male/neutral.webp",
        joy: "personas/estj/templates/en/male/joy.webp",
        empty: "   ",
        invalid: 123 as any,
      },
      internalSecret: "should-not-leak",
    });

    expect(projected?.imageTemplateKey).toBe("en");
    expect(projected?.expressions).toEqual({
      neutral: "personas/estj/templates/en/male/neutral.webp",
      joy: "personas/estj/templates/en/male/joy.webp",
    });
    expect((projected as any)?.internalSecret).toBeUndefined();
  });

  it("supports organization persona image settings CRUD in MemPersonasStorage", async () => {
    const mem = new MemPersonasStorage();
    expect(await mem.getOrganizationPersonaImageSettings("org-1")).toBeUndefined();

    const saved = await mem.upsertOrganizationPersonaImageSettings("org-1", {
      defaultTemplateKey: "en",
      languageTemplateMap: { ko: "ko", en: "en" },
      personaOverrides: { estj: { templateKey: "ja" } },
      updatedBy: "admin-1",
    });
    expect(saved.defaultTemplateKey).toBe("en");
    expect(saved.personaOverrides).toEqual({ estj: { templateKey: "ja" } });

    const fetched = await mem.getOrganizationPersonaImageSettings("org-1");
    expect(fetched?.organizationId).toBe("org-1");

    await mem.deleteOrganizationPersonaImageSettings("org-1");
    expect(await mem.getOrganizationPersonaImageSettings("org-1")).toBeUndefined();
  });
});
