import { describe, it, expect, vi } from "vitest";
import {
  buildBulkTemplatePlan,
  mergePersonaVariantImages,
  bulkPersonaTemplateStartRequestSchema,
  PERSONA_EMOTION_KO_KEYS,
  type PersonaImagesConfig,
} from "../../shared/personaImageTemplates";
import {
  BulkPersonaImageJobManager,
  type BulkPersonaImageJobDeps,
} from "../../server/services/bulkPersonaImageJob";

function makeFullExpressions(prefix: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const ko of PERSONA_EMOTION_KO_KEYS) {
    result[ko] = `${prefix}/${ko}.webp`;
  }
  return result;
}

function createInMemoryDeps(overrides: Partial<BulkPersonaImageJobDeps> = {}) {
  const personasMap = new Map<string, any>();
  const savedBuffers = new Map<string, Buffer>();
  const usageCalls: Array<any> = [];

  const deps: BulkPersonaImageJobDeps = {
    getAllPersonas: async () => Array.from(personasMap.values()),
    getPersona: async (id: string) => personasMap.get(id),
    updatePersonaImages: async (id: string, images: PersonaImagesConfig) => {
      const existing = personasMap.get(id);
      if (existing) {
        personasMap.set(id, { ...existing, images });
      }
    },
    getImageModel: async () => "gemini-2.5-flash-image",
    generateBaseImageDataUrl: vi.fn(async () => "data:image/png;base64,ZmFrZS1iYXNl"),
    generateExpressionImageDataUrl: vi.fn(async () => "data:image/png;base64,ZmFrZS1leHBy"),
    savePersonaImage: vi.fn(async (_dataUrl, personaId, emotion, gender, templateKey, generationId) => {
      const isNeutral = emotion === "neutral" || emotion === "중립";
      const file = isNeutral ? "neutral.webp" : `${emotion}.webp`;
      const prefix = `personas/${personaId}/templates/${templateKey}/${gender}`;
      const imagePath = `${generationId ? `${prefix}/versions/${generationId}` : prefix}/${file}`;
      if (isNeutral) {
        savedBuffers.set(imagePath, Buffer.from("fake-neutral-buffer"));
      }
      return { imagePath };
    }),
    readImageBuffer: vi.fn(async (storageKey: string) => savedBuffers.get(storageKey) ?? null),
    trackUsage: vi.fn((params) => {
      usageCalls.push(params);
    }),
    buildBasePrompt: (mbti, gender) => `base:${mbti}:${gender}`,
    buildExpressionPrompt: (mbti, gender, _traits, _style, emotionDesc) =>
      `expr:${mbti}:${gender}:${emotionDesc}`,
    pacingDelayMs: 0,
    ...overrides,
  };

  return { deps, personasMap, savedBuffers, usageCalls };
}

describe("bulk persona template image plan & merge helpers", () => {
  it("skips complete personas, detects partial missing slots, and computes estimated cost", () => {
    const personas = [
      {
        id: "estj",
        mbti: "ESTJ",
        images: {
          variants: {
            en: {
              base: "personas/estj/templates/en/male/neutral.webp",
              male: { expressions: makeFullExpressions("personas/estj/templates/en/male") },
              female: {
                expressions: {
                  중립: "personas/estj/templates/en/female/neutral.webp",
                  기쁨: "personas/estj/templates/en/female/joy.webp",
                },
              },
            },
          },
        } as PersonaImagesConfig,
      },
      {
        id: "enfp",
        mbti: "ENFP",
        images: {} as PersonaImagesConfig,
      },
    ];

    const plan = buildBulkTemplatePlan({
      personas,
      templateKey: "en",
      genderOption: "both",
    });

    expect(plan.totalPersonaGenderPairs).toBe(4);
    expect(plan.alreadyCompleteCount).toBe(1); // estj:male is 10/10
    expect(plan.pendingItems).toHaveLength(3);

    const estjFemale = plan.pendingItems.find((i) => i.key === "estj:female");
    expect(estjFemale?.hasBase).toBe(true);
    expect(estjFemale?.existingCount).toBe(2);
    expect(estjFemale?.missingImageCount).toBe(8);
    expect(estjFemale?.diversityPresetLabelKo).toBeTruthy();

    const enfpMale = plan.pendingItems.find((i) => i.key === "enfp:male");
    expect(enfpMale?.hasBase).toBe(false);
    expect(enfpMale?.missingImageCount).toBe(10);

    // 8 + 10 + 10 = 28 images
    expect(plan.totalImagesToGenerate).toBe(28);
    expect(plan.totalEstimatedCostUsd).toBeGreaterThan(0);

    // Target filtering (for failed-only retry)
    const retryPlan = buildBulkTemplatePlan({
      personas,
      templateKey: "en",
      genderOption: "both",
      targets: [{ personaId: "estj", gender: "female" }],
    });
    expect(retryPlan.pendingItems).toHaveLength(1);
    expect(retryPlan.totalImagesToGenerate).toBe(8);
  });

  it("plans a full 10-image replacement even when the English set is complete", () => {
    const plan = buildBulkTemplatePlan({
      personas: [{
        id: "estj",
        mbti: "ESTJ",
        images: {
          variants: {
            en: {
              male: { expressions: makeFullExpressions("old-en/male") },
              female: { expressions: makeFullExpressions("old-en/female") },
            },
            ko: { male: { expressions: makeFullExpressions("korean/male") } },
          },
        },
      }],
      templateKey: "en",
      genderOption: "both",
      regenerateAll: true,
    });

    expect(plan.regenerateAll).toBe(true);
    expect(plan.pendingItems).toHaveLength(2);
    expect(plan.pendingItems.every((item) => item.missingImageCount === 10)).toBe(true);
    expect(plan.totalImagesToGenerate).toBe(20);
    expect(plan.totalEstimatedCostUsd).toBeCloseTo(0.78);
  });

  it("merges variant images without overwriting default images, other templates, or other gender", () => {
    const existing: PersonaImagesConfig = {
      base: "personas/intj/male/neutral.webp",
      male: { expressions: { 중립: "personas/intj/male/neutral.webp" } },
      variants: {
        ja: {
          base: "personas/intj/templates/ja/male/neutral.webp",
          male: { expressions: { 중립: "personas/intj/templates/ja/male/neutral.webp" } },
        },
        en: {
          base: "personas/intj/templates/en/male/neutral.webp",
          male: { expressions: { 중립: "personas/intj/templates/en/male/neutral.webp" } },
        },
      },
    };

    const merged = mergePersonaVariantImages(existing, "en", "female", {
      base: "personas/intj/templates/en/female/neutral.webp",
      expressions: { 기쁨: "personas/intj/templates/en/female/joy.webp" },
    });

    expect(merged.base).toBe("personas/intj/male/neutral.webp");
    expect(merged.variants?.ja?.male?.expressions?.중립).toBe("personas/intj/templates/ja/male/neutral.webp");
    expect(merged.variants?.en?.male?.expressions?.중립).toBe("personas/intj/templates/en/male/neutral.webp");
    expect(merged.variants?.en?.female?.expressions?.중립).toBe("personas/intj/templates/en/female/neutral.webp");
    expect(merged.variants?.en?.female?.expressions?.기쁨).toBe("personas/intj/templates/en/female/joy.webp");
  });

  it("requires explicit paid-generation confirmation and valid templateKey in start schema", () => {
    expect(
      bulkPersonaTemplateStartRequestSchema.safeParse({
        templateKey: "en",
        gender: "both",
        confirmed: false,
      }).success,
    ).toBe(false);

    expect(
      bulkPersonaTemplateStartRequestSchema.safeParse({
        templateKey: "ko",
        gender: "male",
        confirmed: true,
      }).success,
    ).toBe(false);

    expect(
      bulkPersonaTemplateStartRequestSchema.safeParse({
        templateKey: "ja",
        gender: "female",
        confirmed: true,
      }).success,
    ).toBe(true);

    expect(
      bulkPersonaTemplateStartRequestSchema.safeParse({
        templateKey: "ko",
        gender: "both",
        regenerateAll: true,
        confirmed: true,
      }).success,
    ).toBe(false);
  });
});

describe("BulkPersonaImageJobManager", () => {
  it("generates all 10 images for ungenerated persona, tracks usage, and persists to DB", async () => {
    const { deps, personasMap, usageCalls } = createInMemoryDeps();
    personasMap.set("intj", { id: "intj", mbti: "INTJ", personalityTraits: ["analytical"], images: {} });

    const manager = new BulkPersonaImageJobManager(deps);
    const { job } = await manager.startJob({
      templateKey: "en",
      gender: "male",
      userId: "admin-1",
    });

    expect(job).not.toBeNull();
    await manager.waitForIdle();

    const finished = manager.getJob(job!.id)!;
    expect(finished.status).toBe("completed");
    expect(finished.generatedImages).toBe(10);
    expect(finished.failedImages).toBe(0);
    expect(finished.succeededItems).toBe(1);
    expect(usageCalls).toHaveLength(10);
    expect(usageCalls[0]).toMatchObject({
      model: "gemini-2.5-flash-image",
      provider: "gemini",
      userId: "admin-1",
      metadata: expect.objectContaining({
        templateKey: "en",
        personaId: "intj",
        gender: "male",
      }),
    });

    const saved = personasMap.get("intj");
    expect(Object.keys(saved.images.variants.en.male.expressions)).toHaveLength(10);
  });

  it("replaces only the English references after a complete versioned set succeeds", async () => {
    const oldEnglish = makeFullExpressions("old-en/male");
    const korean = makeFullExpressions("korean/male");
    const { deps, personasMap } = createInMemoryDeps();
    personasMap.set("intj", {
      id: "intj",
      mbti: "INTJ",
      personalityTraits: ["analytical"],
      images: {
        variants: {
          en: { male: { expressions: oldEnglish } },
          ko: { male: { expressions: korean } },
        },
      },
    });

    const manager = new BulkPersonaImageJobManager(deps);
    const { job } = await manager.startJob({
      templateKey: "en",
      gender: "male",
      regenerateAll: true,
      userId: "admin-1",
    });
    await manager.waitForIdle();

    const finished = manager.getJob(job!.id)!;
    const saved = personasMap.get("intj");
    const englishExpressions = saved.images.variants.en.male.expressions;
    expect(finished.status).toBe("completed");
    expect(Object.values(englishExpressions).every((path: string) => path.includes(`/versions/${job!.id}/`))).toBe(true);
    expect(englishExpressions.neutral).not.toBe(oldEnglish["중립"]);
    expect(saved.images.variants.ko.male.expressions).toEqual(korean);
    expect(deps.savePersonaImage).toHaveBeenCalledWith(
      expect.any(String),
      "intj",
      "neutral",
      "male",
      "en",
      job!.id,
    );
  });

  it("keeps the previous English references when any image in a regenerated pair fails", async () => {
    const oldEnglish = makeFullExpressions("old-en/male");
    const korean = makeFullExpressions("korean/male");
    const { deps, personasMap } = createInMemoryDeps({
      generateExpressionImageDataUrl: vi.fn(async ({ prompt }) => {
        if (prompt.includes("angry")) throw new Error("temporary generation failure");
        return "data:image/png;base64,ZmFrZS1leHBy";
      }),
    });
    personasMap.set("intj", {
      id: "intj",
      mbti: "INTJ",
      images: {
        variants: {
          en: { male: { expressions: oldEnglish } },
          ko: { male: { expressions: korean } },
        },
      },
    });

    const manager = new BulkPersonaImageJobManager(deps);
    const { job } = await manager.startJob({
      templateKey: "en",
      gender: "male",
      regenerateAll: true,
    });
    await manager.waitForIdle();

    expect(manager.getJob(job!.id)!.status).toBe("completed_with_errors");
    expect(personasMap.get("intj").images.variants.en.male.expressions).toEqual(oldEnglish);
    expect(personasMap.get("intj").images.variants.ko.male.expressions).toEqual(korean);
  });

  it("records per-emotion failures and retries ONLY the missing failed emotions", async () => {
    let failAngryAndSad = true;
    const { deps, personasMap, usageCalls } = createInMemoryDeps({
      generateExpressionImageDataUrl: vi.fn(async ({ prompt }) => {
        if (failAngryAndSad && (prompt.includes("angry") || prompt.includes("sad"))) {
          throw new Error("API quota exceeded");
        }
        return "data:image/png;base64,ZmFrZS1leHBy";
      }),
    });
    personasMap.set("enfp", { id: "enfp", mbti: "ENFP", personalityTraits: [], images: {} });

    const manager = new BulkPersonaImageJobManager(deps);
    const first = await manager.startJob({ templateKey: "ja", gender: "female", userId: "admin-1" });
    await manager.waitForIdle();

    const firstJob = manager.getJob(first.job!.id)!;
    expect(firstJob.status).toBe("completed_with_errors");
    expect(firstJob.generatedImages).toBe(8);
    expect(firstJob.failedImages).toBe(2);
    expect(firstJob.items[0].status).toBe("partial");
    expect(firstJob.items[0].failedEmotions.map((f) => f.emotion)).toEqual(["슬픔", "분노"]);
    expect(usageCalls).toHaveLength(8);

    // Retry ONLY failed target — now succeeds and should only call API for the 2 missing emotions!
    failAngryAndSad = false;
    const retry = await manager.startJob({
      templateKey: "ja",
      gender: "both",
      targets: [{ personaId: "enfp", gender: "female" }],
      userId: "admin-1",
    });
    await manager.waitForIdle();

    const retryJob = manager.getJob(retry.job!.id)!;
    expect(retryJob.status).toBe("completed");
    expect(retryJob.totalImages).toBe(2);
    expect(retryJob.generatedImages).toBe(2);
    expect(retryJob.failedImages).toBe(0);
    expect(usageCalls).toHaveLength(10);

    const saved = personasMap.get("enfp");
    expect(Object.keys(saved.images.variants.ja.female.expressions)).toHaveLength(10);
  });

  it("isolates base image failure per persona and continues to remaining personas", async () => {
    const { deps, personasMap } = createInMemoryDeps({
      generateBaseImageDataUrl: vi.fn(async ({ prompt }) => {
        if (prompt.includes("ESTJ")) {
          throw new Error("safety policy blocked");
        }
        return "data:image/png;base64,ZmFrZS1iYXNl";
      }),
    });
    personasMap.set("estj", { id: "estj", mbti: "ESTJ", images: {} });
    personasMap.set("infp", { id: "infp", mbti: "INFP", images: {} });

    const manager = new BulkPersonaImageJobManager(deps);
    const started = await manager.startJob({ templateKey: "zh", gender: "male" });
    await manager.waitForIdle();

    const finished = manager.getJob(started.job!.id)!;
    expect(finished.status).toBe("completed_with_errors");
    expect(finished.succeededItems).toBe(1);
    expect(finished.failedItems).toBe(1);
    expect(finished.items.find((i) => i.personaId === "estj")?.status).toBe("failed");
    expect(finished.items.find((i) => i.personaId === "infp")?.status).toBe("succeeded");
  });

  it("supports clean cancellation and prevents concurrent overlapping jobs", async () => {
    let releaseFirstBase!: () => void;
    const firstBaseGate = new Promise<void>((resolve) => {
      releaseFirstBase = resolve;
    });

    const { deps, personasMap } = createInMemoryDeps({
      generateBaseImageDataUrl: vi.fn(async () => {
        await firstBaseGate;
        return "data:image/png;base64,ZmFrZS1iYXNl";
      }),
    });
    personasMap.set("intj", { id: "intj", mbti: "INTJ", images: {} });
    personasMap.set("entp", { id: "entp", mbti: "ENTP", images: {} });

    const manager = new BulkPersonaImageJobManager(deps);
    const started = await manager.startJob({ templateKey: "en", gender: "male" });
    expect(started.job).not.toBeNull();

    // Second start while running should be rejected with alreadyRunningJobId
    const second = await manager.startJob({ templateKey: "en", gender: "male" });
    expect(second.job).toBeNull();
    expect(second.alreadyRunningJobId).toBe(started.job!.id);

    manager.cancelJob(started.job!.id);
    releaseFirstBase();
    await manager.waitForIdle();

    const finished = manager.getJob(started.job!.id)!;
    expect(finished.status).toBe("cancelled");
    expect(finished.generatedImages).toBe(1); // base persisted before stopping
    expect(finished.items[1].status).toBe("cancelled");
  });
});
