import { beforeEach, describe, expect, it, vi } from "vitest";
import { newCultureValues } from "../../shared/cultureMap";
import type { ScenarioPersona } from "../../server/services/aiService";
const sdk = vi.hoisted(() => ({ gemini: vi.fn(), text: vi.fn(), openai: vi.fn() }));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class { models = { generateContentStream: sdk.gemini, generateContent: sdk.text }; },
}));
vi.mock("openai", () => ({
  default: class { chat = { completions: { create: sdk.openai } }; },
}));
vi.mock("../../server/utils/globalMBTICache", () => ({
  GlobalMBTICache: { getInstance: () => ({ getMBTIPersona: () => null }) },
}));
vi.mock("../../server/services/aiUsageTracker", () => ({
  trackUsage: vi.fn(), getModelPricingKey: (model: string) => model,
  extractOpenAITokens: (response: any) => ({
    promptTokens: response.usage?.prompt_tokens ?? 0,
    completionTokens: response.usage?.completion_tokens ?? 0,
  }),
}));
vi.mock("../../server/utils/concurrency", () => ({
  conversationSemaphore: { run: (fn: any) => fn() },
  feedbackSemaphore: { run: (fn: any) => fn() },
  retryWithBackoff: (fn: any) => fn(),
}));
import { OptimizedGeminiProvider } from "../../server/services/providers/optimizedGeminiProvider";
import { OpenAIProvider } from "../../server/services/providers/openaiProvider";
import { OpenRouterProvider } from "../../server/services/providers/openrouterProvider";
import { AIServiceFactory } from "../../server/services/aiServiceFactory";
import { runCultureExperiment } from "../../server/services/cultureMap/experiment";

const persona: ScenarioPersona = {
  id: "controlled-actor", name: "Actor", role: "담당자", personality: "신중함",
  responseStyle: "차분함", goals: ["안전"], background: "제품 개발팀",
};
const snapshot = {
  enabled: true, profileId: "00000000-0000-4000-8000-000000000001",
  profileVersion: 1, snapshotVersion: 1, name: "Custom", country: "Custom", region: "",
  intensity: 70, overrides: {}, sources: [], dimensions: { ...newCultureValues(), leading: 80 },
};
async function consume(provider: any, culture: any) {
  const stream = await provider.generateStreamingResponse({
    id: "culture-controlled-comparison", personas: [{ ...persona, culture }], difficulty: 2,
    context: { playerRole: { position: "책임자" } }, personaSwitchMode: "none",
  }, [], persona, "고정 업무 상황과 발화", "ko", "학습자");
  const chunks: string[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}
beforeEach(() => {
  vi.clearAllMocks();
  sdk.gemini.mockImplementation(async () => (async function* () {
    yield { candidates: [{ content: { parts: [{ text: "응답" }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 } };
  })());
  sdk.openai.mockImplementation(async () => (async function* () {
    yield { choices: [{ delta: { content: "응답" } }], usage: { prompt_tokens: 100, completion_tokens: 20 } };
  })());
});
describe("culture experiment existing provider SDK payloads (mock SDK only)", () => {
  it.each(["gemini", "openai", "openrouter"])("%s keeps model and other prompt content fixed while adding only the bound culture layer", async kind => {
    const provider = kind === "gemini" ? new OptimizedGeminiProvider("test", "gemini-2.5-flash")
      : kind === "openai" ? new OpenAIProvider("test", "gpt-4o-mini")
      : new OpenRouterProvider("test", "openai/gpt-4o-mini");
    const spy = kind === "gemini" ? sdk.gemini : sdk.openai;
    await consume(provider, { enabled: false });
    await consume(provider, snapshot);
    await consume(provider, { ...snapshot, intensity: 0 });
    const [off, on, zero] = spy.mock.calls.map(call => call[0]);
    const prompt = (payload: any) => kind === "gemini" ? payload.config.systemInstruction : payload.messages[0].content;
    expect(prompt(off)).not.toContain("CULTURE_CONTEXT");
    expect(prompt(on)).toContain('[CULTURE_CONTEXT actorId="controlled-actor"');
    expect(prompt(on)).toContain("acknowledge role hierarchy");
    expect(prompt(on).split("\n[CULTURE_CONTEXT")[0]).toBe(prompt(off));
    expect(prompt(zero)).toBe(prompt(off));
    expect(off.model).toBe(on.model);
    expect(off).toEqual(zero);
    if (kind === "gemini") expect(off.contents).toEqual(on.contents);
    else expect(off.messages.slice(1)).toEqual(on.messages.slice(1));
  });
  it.each(["gemini", "openai", "openrouter"])("%s receives all five fixed experiment inputs", async kind => {
    const provider = kind === "gemini" ? new OptimizedGeminiProvider("test", "gemini-2.5-flash")
      : kind === "openai" ? new OpenAIProvider("test", "gpt-4o-mini")
      : new OpenRouterProvider("test", "openai/gpt-4o-mini");
    const fixed = {
      name: "FIXED_NAME", personality: "FIXED_PERSONALITY", organization: "FIXED_ORGANIZATION",
      role: "FIXED_ROLE", playerRole: "FIXED_PLAYER_ROLE",
    };
    await runCultureExperiment(
      { mode: "provider", confirmPaidRun: true, language: "ko", repetitions: 1, fixed, variants: [] },
      [{ id: "off", label: "OFF", culture: { enabled: false } }],
      { service: provider, policy: { provider: kind as "gemini", model: "test" }, estimateCost: () => null },
    );
    const spy = kind === "gemini" ? sdk.gemini : sdk.openai;
    expect(spy.mock.calls.length).toBeGreaterThan(0);
    for (const [payload] of spy.mock.calls) {
      const sent = JSON.stringify(payload);
      for (const value of Object.values(fixed)) expect(sent).toContain(value);
      // The module's own fixed goal and response style must match across providers too.
      expect(sent).toContain("필수 품질과 안전을 지키며");
      expect(sent).toContain("상대방을 존중하며 자연스러운 업무 대화를 한다.");
    }
  });
  it.each(["openai", "openrouter"])("%s sends the same learner role, name and speech guidance with and without streaming", async kind => {
    const provider = kind === "openai" ? new OpenAIProvider("test", "gpt-4o-mini")
      : new OpenRouterProvider("test", "openai/gpt-4o-mini");
    const scenario = {
      id: "s", personas: [persona], difficulty: 2, context: { playerRole: { position: "팀장" } },
      modeTransitionHint: "MODE_HINT",
    } as any;
    const actor = { ...persona, role: "사원" };
    for await (const _ of await provider.generateStreamingResponse(scenario, [], actor, "발화", "ko", "김학습")) { /* drain */ }
    sdk.openai.mockResolvedValue({ choices: [{ message: { content: "{}" } }] });
    await provider.generateResponse(scenario, [], actor, "발화", "ko", "김학습");
    const [streaming, normal] = sdk.openai.mock.calls.map(call => call[0].messages[0].content as string);
    const between = (prompt: string) => prompt.slice(prompt.indexOf("상대방(사용자) 역할:"), prompt.indexOf("대화 규칙:"));
    const guidance = between(streaming).split("MODE_HINT")[0];
    expect(between(normal).split("MODE_HINT")[0]).toBe(guidance);
    for (const value of ["[팀장]", "김학습님", "직위가 낮습니다", "모드 전환 안내"]) expect(guidance).toContain(value);
    const rule = (prompt: string) => prompt.split("\n").find(line => line.startsWith("6. "));
    expect(rule(streaming)).toContain("김학습(팀장)");
    expect(rule(streaming)).toBe(rule(normal));
  });
  it("leaves the normal Gemini conversation prompt without the experiment-only settings", async () => {
    await consume(new OptimizedGeminiProvider("test", "gemini-2.5-flash"), { enabled: false });
    const prompt = sdk.gemini.mock.calls[0][0].config.systemInstruction;
    for (const value of [persona.personality, persona.background, persona.responseStyle, "페르소나 설정"])
      expect(prompt).not.toContain(value);
    expect(prompt).toContain("당신의 목표: 최적의 결과 도출");
    expect(prompt).toContain("**핵심 성격 특성**: 균형 잡힌 성격");
  });
  it("strict creation refuses unimplemented providers rather than silently switching models", () => {
    expect(() => AIServiceFactory.createServiceWithPolicy({ provider: "claude", model: "claude-test" }, { strict: true })).toThrow("does not support");
    expect(() => AIServiceFactory.createServiceWithPolicy({ provider: "custom", model: "custom-test" }, { strict: true })).toThrow("does not support");
  });
  it.each(["gemini", "openai", "openrouter"])("%s forwards the autofill abort signal and pinned model to its text SDK", async kind => {
    sdk.text.mockResolvedValue({ text: "{}" });
    sdk.openai.mockResolvedValue({ choices: [{ message: { content: "{}" } }], usage: { prompt_tokens: 20, completion_tokens: 2 } });
    const controller = new AbortController();
    const provider = kind === "gemini" ? new OptimizedGeminiProvider("test", "gemini-2.5-flash")
      : kind === "openai" ? new OpenAIProvider("test", "gpt-4o-mini")
      : new OpenRouterProvider("test", "openai/gpt-4o-mini");
    expect(await provider.generateText("자동 채움 JSON", { signal: controller.signal })).toBe("{}");
    const call = (kind === "gemini" ? sdk.text : sdk.openai).mock.calls[0];
    expect(call[0].model).toBe(kind === "gemini" ? "gemini-2.5-flash" : kind === "openai" ? "gpt-4o-mini" : "openai/gpt-4o-mini");
    expect(kind === "gemini" ? call[0].config.abortSignal : call[1].signal).toBe(controller.signal);
  });
});
