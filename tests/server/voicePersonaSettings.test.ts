import { describe, expect, it } from "vitest";
import { buildPersonaSettingsLines } from "../../server/services/conversationContextBuilder";
import { buildRuntimePersonaProfile, RUNTIME_PERSONA_PROFILE_KEY } from "../../server/services/runtimeScenario";
import {
  buildReconnectSystemInstructions,
  buildSystemInstructions,
} from "../../server/services/voice/systemPromptBuilder";

const scenario = { difficulty: 2, context: { situation: "일정 협의" } };
const actor = {
  id: "p1",
  name: "김서연",
  position: "팀장",
  department: "개발팀",
  personality: "차분함",
  responseStyle: "결론부터 말함",
  background: "10년차 개발자",
  goals: ["일정 사수", "품질 유지"],
};
const mbti = {
  communication_style: "직설적",
  communication_patterns: { opening_style: "바로 본론", win_conditions: ["합의 도출"] },
  background: { personal_values: ["신뢰", "책임"] },
};

// 글자 대화(conversations 라우트)가 제공자에게 넘기는 설정
const textSettings = (persona: any, live: any, snapshotBound: boolean) =>
  buildPersonaSettingsLines(buildRuntimePersonaProfile(persona, live, snapshotBound));

const voice = (persona: any, live: any, extra: object = {}, language: "ko" | "en" = "ko") =>
  buildSystemInstructions({ ...scenario, ...extra }, persona, live, undefined, language, false);

describe("voice persona settings parity with text chat", () => {
  it("includes personality, response style, background and goals from the scenario persona", () => {
    const prompt = voice(actor, null);
    expect(prompt).toContain("- 성격: 차분함\n- 응답 스타일: 결론부터 말함\n- 배경: 10년차 개발자\n- 목표: 일정 사수, 품질 유지");
    expect(prompt).toContain(textSettings(actor, null, false));
  });

  it("uses the live MBTI profile like text chat for unpublished runs", () => {
    const prompt = voice(actor, mbti);
    expect(prompt).toContain("- 배경: 신뢰, 책임\n- 목표: 합의 도출");
    expect(prompt).toContain(textSettings(actor, mbti, false));
  });

  it("does not let a live profile override a run snapshot", () => {
    const prompt = voice(actor, mbti, { _snapshotBound: true });
    expect(prompt).toContain(textSettings(actor, null, true));
    expect(prompt).not.toContain("- 배경: 신뢰, 책임");
  });

  it("uses the published runtime profile when the persona carries one", () => {
    const published = { ...actor, [RUNTIME_PERSONA_PROFILE_KEY]: mbti };
    expect(voice(published, mbti)).toContain(textSettings(published, null, true));
  });

  it("keeps the settings after reconnect in other languages", () => {
    const prompt = buildReconnectSystemInstructions(voice(actor, null, {}, "en"), "en");
    expect(prompt).toContain(`# Persona Settings\n${textSettings(actor, null, false)}`);
  });
});

describe("voice conversation goal section", () => {
  const goalSection = (prompt: string) => prompt.split("## 대화 목표\n")[1].split("\n\n")[0];
  const defaults = "- 상호 이해 증진\n- 문제 해결";

  it("uses the scenario persona goals instead of generic defaults", () => {
    const prompt = voice(actor, { communication_style: "직설적" });
    expect(goalSection(prompt)).toBe("- 일정 사수\n- 품질 유지");
    expect(prompt).not.toContain("상호 이해 증진");
  });

  it("matches the settings goals when MBTI win conditions exist", () => {
    expect(goalSection(voice(actor, mbti))).toBe("- 합의 도출");
    expect(goalSection(voice(actor, mbti, { _snapshotBound: true }))).toBe("- 일정 사수\n- 품질 유지");
  });

  it("uses the goals captured in a run snapshot profile", () => {
    const { goals: _goals, ...withoutGoals } = actor;
    const captured = { ...withoutGoals, [RUNTIME_PERSONA_PROFILE_KEY]: buildRuntimePersonaProfile(withoutGoals, mbti) };
    const prompt = voice(captured, captured[RUNTIME_PERSONA_PROFILE_KEY]);
    expect(prompt).toContain("- 목표: 합의 도출");
    expect(goalSection(prompt)).toBe("- 합의 도출");
  });

  it("keeps persona goals when MBTI win conditions are empty", () => {
    const empty = { communication_patterns: { win_conditions: [] } };
    expect(goalSection(voice(actor, empty))).toBe("- 일정 사수\n- 품질 유지");
  });

  it("accepts a single goal field", () => {
    const { goals: _goals, ...rest } = actor;
    expect(goalSection(voice({ ...rest, goal: "예산 확보" }, null))).toBe("- 예산 확보");
  });

  it("falls back to generic defaults only when the persona has no goals", () => {
    const { goals: _goals, ...withoutGoals } = actor;
    expect(goalSection(voice(withoutGoals, null))).toBe(defaults);
  });
});
