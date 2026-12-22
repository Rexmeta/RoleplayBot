import { describe, expect, it } from "vitest";
import { CONVERSATION_LANGUAGES } from "../../shared/conversationLanguage";
import {
  buildPersonaXPrompt, buildPersonaXTextScenario, personaXInputFromRun, personaXPromptSection,
  type PersonaXPromptInput,
} from "../../server/services/personaX/personaXPrompt";
import { buildScenarioCultureLayer } from "../../server/services/cultureMap/prompt";
import { USER_PERSONA_LANG_PROHIBITION } from "../../server/services/voice/prompts/languageInstructions";

const base: PersonaXPromptInput = {
  name: "Mina",
  description: "따뜻한 선배",
  greeting: "안녕, 오랜만이야",
  personality: { traits: ["다정함"], speechStyle: "반말" },
  scene: { setting: "비 오는 카페", mood: "잔잔함", genre: "일상" },
  userName: "Sam",
  language: "en",
  difficulty: 3,
};

// 출력 형식 줄만 모드별로 다르다.
const withoutFormat = (prompt: string) => prompt.split("\n").filter(l => !l.startsWith("출력 형식:")).join("\n");

describe("PersonaX prompt builder", () => {
  it("text and voice share the same body; only the output-format line differs", () => {
    const text = buildPersonaXPrompt(base, "text");
    const voice = buildPersonaXPrompt(base, "voice");
    expect(text).not.toBe(voice);
    expect(withoutFormat(text)).toBe(withoutFormat(voice));
  });

  it.each(CONVERSATION_LANGUAGES)("applies the same %s language lock to both modes", language => {
    for (const mode of ["text", "voice"] as const) {
      expect(buildPersonaXPrompt({ ...base, language }, mode)).toContain(USER_PERSONA_LANG_PROHIBITION[language]);
    }
  });

  it("keeps the character-speaks-first rule and scene in both modes", () => {
    for (const mode of ["text", "voice"] as const) {
      const prompt = buildPersonaXPrompt(base, mode);
      expect(prompt).toContain("당신이 먼저 짧게 말하세요");
      expect(prompt).toContain("이미 진행 중인 대화나 재연결에서는 첫 인사를 반복하지 말고");
      expect(prompt).toContain("비 오는 카페");
    }
  });

  it("reflects difficulty in both modes and changes with the level", () => {
    const low = buildPersonaXPrompt({ ...base, difficulty: 1 }, "voice");
    const high = buildPersonaXPrompt({ ...base, difficulty: 4 }, "voice");
    expect(low).toContain("[Conversation difficulty: Level 1");
    expect(high).toContain("[Conversation difficulty: Level 4");
    expect(buildPersonaXPrompt({ ...base, difficulty: 4 }, "text")).toContain("[Conversation difficulty: Level 4");
  });

  it("builds text and voice inputs identically from a stored run", () => {
    const input = personaXInputFromRun({
      persona: { name: "Mina", greeting: null }, snapshot: { scene: base.scene },
      userName: "Sam", language: "ja", difficulty: 2,
    });
    expect(input.scene).toEqual(base.scene);
    expect(input.language).toBe("ja");
  });
});

describe("PersonaX policy boundary", () => {
  const scenario = buildPersonaXTextScenario(base, "p1", 3) as any;

  it("never carries organization override, culture, evaluation or simulation layers", () => {
    for (const key of [
      "_overridePromptBlock", "_organizationOverride", "_forbiddenPhrases", "_evaluationCriteriaSnapshot",
      "evaluationHarness", "evaluationCriteriaSetId", "flowGraph", "simulationConfig", "simulationHarness",
      "npcBehaviorHarness", "playerConstraints", "simulationStateBlock", "allPersonas",
    ]) expect(scenario).not.toHaveProperty(key);
    expect(scenario.personas).toEqual([]);
  });

  it("adds no culture layer and the prompt text mentions none of those layers", () => {
    expect(buildScenarioCultureLayer(scenario, { id: "p1" })).toBe("");
    const prompt = buildPersonaXPrompt(base, "text");
    for (const marker of ["CULTURE_CONTEXT", "SIMULATION_STATE", "조직 지침", "평가"]) {
      expect(prompt).not.toContain(marker);
    }
  });

  it("injects the same body the voice path uses into provider prompts", () => {
    expect(personaXPromptSection(scenario)).toContain(withoutFormat(buildPersonaXPrompt({ ...base, difficulty: 3 }, "voice")));
    expect(personaXPromptSection({})).toBe("");
  });
});
