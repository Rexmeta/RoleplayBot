import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rows = vi.hoisted(() => new Map<string, string>());
vi.mock("../../server/storage", () => ({
  storage: {
    getSystemSettingsByCategory: async () => [...rows].map(([key, value]) => ({ key, value })),
    upsertSystemSetting: async ({ key, value }: { key: string; value: string }) => { rows.set(key, value); },
  },
}));
vi.mock("../../server/services/aiServiceFactory", () => ({ generateFeedback: vi.fn(), getAIServiceForFeature: vi.fn(), getModelForFeature: vi.fn() }));
vi.mock("../../server/services/aiUsageTracker", () => ({ trackUsage: vi.fn() }));
vi.mock("../../server/middleware/tokenQuotaMiddleware", () => ({ checkTokenQuota: (_q: unknown, _s: unknown, next: () => void) => next() }));

import createRouter from "../../server/routes/evaluationCriteria";
import { storage } from "../../server/storage";
import { getRubricTemplates } from "../../server/data/localizedRubricTemplates";
import { getRealtimeVoiceGuidelines, getTextModeGuidelines } from "../../server/services/conversationDifficultyPolicy";
import { CONTENT_LOCALES, detectContentLocale } from "../../shared/contentLocale";

const app = express();
app.use(express.json());
app.use(createRouter((req: any, _res: unknown, next: () => void) => { req.user = { id: "admin", role: "admin" }; next(); }));

const custom = { name: "Custom", description: "d", responseLength: "r", tone: "custom tone", pressure: "p", feedback: "f", constraints: ["c"] };

describe("language versions of difficulty settings", () => {
  beforeEach(async () => {
    rows.clear();
    await request(app).post("/api/admin/difficulty-settings/reset?lang=ja").expect(200);
    rows.clear();
    await request(app).put("/api/admin/difficulty-settings").send({ settings: {} }).expect(200);
  });

  it("keeps legacy rows as the Korean fallback only", async () => {
    rows.set("level_1", JSON.stringify({ ...custom, level: 1, name: "기존 설정" }));
    const ko = await request(app).get("/api/admin/difficulty-settings").expect(200);
    const en = await request(app).get("/api/admin/difficulty-settings?lang=en").expect(200);
    expect(ko.body[1].name).toBe("기존 설정");
    expect(en.body[1].name).not.toBe("기존 설정");
    expect(Object.keys(en.body)).toEqual(["1", "2", "3", "4"]);
  });

  it("saves and resets one language, and applies it at runtime", async () => {
    rows.set("level_2", JSON.stringify({ ...custom, level: 2, name: "기존 설정" }));
    await request(app).put("/api/admin/difficulty-settings/2?lang=en").send(custom).expect(200);
    expect(getTextModeGuidelines(2, "en")).toContain("Tone: custom tone");
    expect(getRealtimeVoiceGuidelines(2, "en")).toContain("custom tone");
    expect(getTextModeGuidelines(2, "ko")).toContain("기존 설정");
    expect(getTextModeGuidelines(2, "zh")).not.toContain("custom tone");
    // 미등록 언어는 한국어 설정으로 폴백
    expect(getTextModeGuidelines(2, "fr")).toBe(getTextModeGuidelines(2, "ko"));

    await request(app).post("/api/admin/difficulty-settings/reset?lang=en").expect(200);
    expect(getTextModeGuidelines(2, "en")).not.toContain("custom tone");
    expect(rows.get("level_2")).toContain("기존 설정");
  });

  it("rejects unsupported languages and levels", async () => {
    await request(app).get("/api/admin/difficulty-settings?lang=fr").expect(400);
    await request(app).put("/api/admin/difficulty-settings/9?lang=en").send(custom).expect(400);
  });
});

describe("language versions of rubric templates", () => {
  it.each(CONTENT_LOCALES)("provides complete %s templates", async (locale) => {
    const response = await request(app).get(`/api/admin/evaluation-criteria/templates?lang=${locale}`).expect(200);
    expect(response.body).toHaveLength(getRubricTemplates("ko").length);
    for (const template of getRubricTemplates(locale)) {
      const texts = [template.name, template.description, ...template.dimensions.flatMap((dimension) => [
        dimension.name, dimension.evaluationPrompt,
        ...dimension.scoringRubric.flatMap((band) => [band.label, band.description, band.behaviorAnchor]),
      ])];
      expect(texts.every((text) => !!text)).toBe(true);
      if (locale !== "ko") expect(texts.some((text) => /[가-힣]/.test(String(text)))).toBe(false);
    }
  });

  it("detects the language of authored content", () => {
    expect([detectContentLocale("기본 평가 AI"), detectContentLocale("Reporting"), detectContentLocale("報告の構成"), detectContentLocale("汇报结构")])
      .toEqual(["ko", "en", "ja", "zh"]);
  });
});

it("returns the original text beside a translation so editing cannot overwrite it", async () => {
  const dim = { id: "d1", name: "경청", description: "설명", scoringRubric: [{ score: 2, label: "미흡", description: "d", behaviorAnchor: "a" }] };
  Object.assign(storage, {
    getEvaluationCriteriaSetWithDimensions: async () => ({ id: "s1", name: "기준", description: "설명", dimensions: [dim] }),
    getEvaluationCriteriaSetTranslation: async () => ({ name: "Criteria", description: "About" }),
    getEvaluationDimensionTranslation: async () => ({ name: "Listening", description: "About", scoringRubric: [{ score: 2, label: "Poor", description: "d" }] }),
  });
  const { body } = await request(app).get("/api/admin/evaluation-criteria/s1?lang=en").expect(200);
  expect(body).toMatchObject({ name: "Criteria", original: { name: "기준" } });
  expect(body.dimensions[0]).toMatchObject({ name: "Listening", original: { name: "경청" } });
  expect(body.dimensions[0].scoringRubric[0]).toMatchObject({ label: "Poor", behaviorAnchor: "a" });
});
