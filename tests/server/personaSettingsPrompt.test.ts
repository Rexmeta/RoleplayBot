import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScenarioPersona } from "../../server/services/aiService";

const sdk = vi.hoisted(() => ({ gemini: vi.fn(), geminiStream: vi.fn(), openai: vi.fn(), mbti: vi.fn() }));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class { models = { generateContent: sdk.gemini, generateContentStream: sdk.geminiStream }; },
}));
vi.mock("openai", () => ({
  default: class { chat = { completions: { create: sdk.openai } }; },
}));
vi.mock("../../server/utils/globalMBTICache", () => ({
  GlobalMBTICache: { getInstance: () => ({ getMBTIPersona: sdk.mbti, isWarmUp: () => true }) },
}));
vi.mock("../../server/services/aiUsageTracker", () => ({
  trackUsage: vi.fn(), getModelPricingKey: (model: string) => model,
  extractOpenAITokens: () => ({ promptTokens: 0, completionTokens: 0 }),
  extractGeminiTokens: () => ({ promptTokens: 0, completionTokens: 0 }),
}));
vi.mock("../../server/utils/concurrency", () => ({
  conversationSemaphore: { run: (fn: any) => fn() },
  feedbackSemaphore: { run: (fn: any) => fn() },
  retryWithBackoff: (fn: any) => fn(),
}));

import { OptimizedGeminiProvider } from "../../server/services/providers/optimizedGeminiProvider";
import { OpenAIProvider } from "../../server/services/providers/openaiProvider";
import { OpenRouterProvider } from "../../server/services/providers/openrouterProvider";

const persona: ScenarioPersona = {
  id: "istj", name: "박준영", role: "팀장", personality: "PERSONALITY_차분하고 단호함",
  responseStyle: "STYLE_핵심부터 말함", background: "BACKGROUND_정직", goals: ["GOAL_품질", "GOAL_신뢰"],
};
const SETTINGS = [
  "- 성격: PERSONALITY_차분하고 단호함",
  "- 응답 스타일: STYLE_핵심부터 말함",
  "- 배경: BACKGROUND_정직",
  "- 목표: GOAL_품질, GOAL_신뢰",
].join("\n");

async function systemPrompt(kind: string, streaming: boolean, scenario: any, actor: any): Promise<string> {
  const provider = kind === "gemini" ? new OptimizedGeminiProvider("test", "gemini-2.5-flash")
    : kind === "openai" ? new OpenAIProvider("test", "gpt-4o-mini")
    : new OpenRouterProvider("test", "openai/gpt-4o-mini");
  if (streaming) {
    for await (const _ of await provider.generateStreamingResponse!(scenario, [], actor, "안녕하세요", "ko")) { /* drain */ }
  } else {
    await provider.generateResponse(scenario, [], actor, undefined, "ko");
  }
  return kind === "gemini"
    ? (streaming ? sdk.geminiStream : sdk.gemini).mock.calls.at(-1)![0].config.systemInstruction
    : sdk.openai.mock.calls.at(-1)![0].messages[0].content;
}

beforeEach(() => {
  vi.clearAllMocks();
  sdk.mbti.mockReturnValue(null);
  sdk.gemini.mockResolvedValue({ text: '{"content":"응답","emotion":"중립","emotionReason":"-"}' });
  sdk.geminiStream.mockImplementation(async () => (async function* () {})());
  sdk.openai.mockImplementation(async (body: any) => body.stream
    ? (async function* () {})()
    : { choices: [{ message: { content: "응답" } }] });
});

describe("normal conversation persona settings (mock SDK)", () => {
  const cases = ["gemini", "openai", "openrouter"].flatMap(kind => [[kind, false], [kind, true]] as const);

  it.each(cases)("%s (streaming=%s) sends personality, response style, background and goals", async (kind, streaming) => {
    expect(await systemPrompt(kind, streaming, { id: "s", difficulty: 2 }, persona)).toContain(SETTINGS);
  });

  it.each([false, true])("Gemini (streaming=%s) keeps the caller's settings and MBTI traits after enrichment", async streaming => {
    sdk.mbti.mockReturnValue({
      mbti: "ISTJ", personality_traits: ["TRAIT_신중함"], background: { personal_values: ["VALUE_약속"] },
    });
    const scenario = { id: "s", personas: [{ id: "istj", name: "박준영", personaRef: "istj.json", goal: "SCENARIO_GOAL" }] };
    const prompt = await systemPrompt("gemini", streaming, scenario, persona);
    expect(prompt).toContain(SETTINGS);
    expect(prompt).toContain("**핵심 성격 특성**: TRAIT_신중함");
    expect(prompt).toContain("당신의 목표: SCENARIO_GOAL");
    expect(prompt).not.toContain("[object Object]");
  });

  it("Gemini uses the persona's own personality and goals when there is no MBTI profile or scenario goal", async () => {
    const prompt = await systemPrompt("gemini", false, { id: "s" }, persona);
    expect(prompt).toContain("**핵심 성격 특성**: PERSONALITY_차분하고 단호함");
    expect(prompt).toContain("당신의 목표: GOAL_품질, GOAL_신뢰");
  });

  // PersonaX user personas carry an object personality and no style/background/goals.
  it.each(cases)("%s (streaming=%s) omits settings a user persona does not have", async (kind, streaming) => {
    const userPersona = { id: "u", name: "친구", role: "대화 상대", personality: { traits: ["다정"] } };
    const prompt = await systemPrompt(kind, streaming, { id: "u" }, userPersona);
    expect(prompt).toContain("친구");
    expect(prompt).not.toMatch(/\[object Object\]|undefined|- 응답 스타일:/);
  });
});
