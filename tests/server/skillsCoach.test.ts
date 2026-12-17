import { describe, it, expect } from "vitest";
import {
  library,
  observe,
  branch,
  matchesSource,
} from "../../server/services/coaching/policy";
const mapping = {
  org: "a",
  scenario: "review",
  key: "questions",
  skill: "explore",
  target: 80,
  weight: 40,
};
const config = JSON.stringify([
  mapping,
  { ...mapping, key: "agreement", skill: "agree", weight: 30 },
]);
const skills = library(config, "a", "review");
const turns = [
  {
    sender: "ai" as const,
    message: "다른 팀 요청이 많았습니다.",
    timestamp: "1",
  },
  {
    sender: "user" as const,
    message: "시간 관리를 잘해주세요.",
    timestamp: "2",
  },
  { sender: "ai" as const, message: "FUTURE", timestamp: "3" },
];
const score = {
  category: "questions",
  name: "질문",
  score: 5,
  maxScore: 10,
  feedback: "질문하기",
  icon: "",
  color: "",
};
const evidence = {
  turnIndex: 1,
  quote: "시간 관리를",
  behaviorObserved: "",
  rubricBand: "",
  reason: "",
};
const detail = { ...score, evidence: [evidence] };
describe("skills coach", () => {
  it("isolates tenant and scenario", () => {
    expect(skills).toHaveLength(2);
    expect(library(config, "b", "review")).toEqual([]);
    expect(library(config, "a", "exam")).toEqual([]);
  });
  it("defaults off and rejects malformed or duplicate mappings", () => {
    for (const input of [
      undefined,
      "{",
      JSON.stringify([mapping, mapping]),
      JSON.stringify([{ ...mapping, target: 0 }]),
    ])
      expect(library(input, "a", "review")).toEqual([]);
  });
  it("links a detailed quote to a learner utterance", () => {
    expect(observe(skills, [score], [detail], turns)[0].scene?.index).toBe(1);
  });
  it("does not attribute AI speech, ambiguous quotes or fallback quotes", () => {
    for (const e of [
      { ...evidence, quote: turns[0].message },
      { ...evidence, isSystemFallback: true },
    ]) {
      expect(
        observe(skills, [score], [{ ...detail, evidence: [e] }], turns)[0]
          .scene,
      ).toBeUndefined();
    }
    expect(
      observe(skills, [score], [detail], [...turns, turns[1]])[0].scene,
    ).toBeUndefined();
  });
  it("rejects changed, interrupted, unconfirmed or voice history", () => {
    expect(matchesSource(turns, turns, false)).toBe(true);
    expect(matchesSource(turns, turns, true)).toBe(false);
    for (const diff of [
      { message: "정정" },
      { interrupted: true },
      { voiceTurnId: "v" },
    ])
      expect(
        matchesSource(
          turns,
          turns.map((t) => ({ ...t, ...diff })),
          false,
        ),
      ).toBe(false);
  });
  it("prioritizes weighted gaps and never invents missing scores", () => {
    const second = { ...score, category: "agreement", score: 1 };
    expect(
      observe(skills, [score, second], [detail, second], turns)[0].key,
    ).toBe("agreement");
    expect(observe(skills, [score], [], turns)).toEqual([]);
  });
  it("cuts off future context and preserves the original", () => {
    const copy = structuredClone(turns);
    expect(branch(turns, 1, "무슨 요청인가요?").map((t) => t.message)).toEqual([
      turns[0].message,
      "무슨 요청인가요?",
    ]);
    expect(turns).toEqual(copy);
  });
  it("rejects an AI target and empty or oversized answers", () => {
    expect(() => branch(turns, 2, "test")).toThrow();
    for (const answer of [" ", "x".repeat(1201)])
      expect(() => branch(turns, 1, answer)).toThrow();
  });
});
