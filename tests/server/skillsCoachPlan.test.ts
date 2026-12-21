import { describe, it, expect } from "vitest";
import {
  schedule,
  canSubmit,
  summary,
  verify,
  prompt,
  findScene,
  type TaskRow,
} from "../../server/services/coaching/plan";
const start = Date.parse("2026-12-17T12:00:00Z");
const day = 86400000;
const plan = schedule("원인 탐색", [], "", start);
const task: TaskRow = {
  ...plan[1],
  id: "test",
  calls: 0,
  leaseUntil: null,
  answer: null,
  result: null,
};
const now = start + day * 7;
describe("personal coaching plan", () => {
  it("opens exactly at 72 and 168 hours", () => {
    expect(plan.map((t) => t.dueAt.getTime())).toEqual([start + day * 3, now]);
    expect(summary(task, now - 1).state).toBe("scheduled");
    expect(canSubmit(task, "답변", now - 1)).toBe(false);
    expect(canSubmit(task, "답변", now)).toBe(true);
  });
  it("keeps the transfer prompt and rubric off summary responses", () => {
    expect(Object.keys(summary(task, now))).toEqual([
      "id",
      "kind",
      "dueAt",
      "state",
    ]);
    expect(new Set(plan.map((s) => s.sceneId)).size).toBe(2);
  });
  it("avoids reusing earlier scenarios and prioritizes a new transfer", () => {
    const used = [
      ...plan.map((t) => t.sceneId),
      ...Array.from({ length: 5 }, (_, j) => "v2-0-" + j),
    ];
    const next = schedule("원인 탐색", used, "", now);
    expect(next.map((t) => t.kind)).toEqual(["transfer"]);
    expect(
      schedule("원인 탐색", used, findScene(next[0].sceneId)!.cue, now),
    ).toEqual([]);
    expect(schedule("다른 스킬", [], "", now)).toEqual([]);
  });
  it("uses different material for each skill", () => {
    const items = ["원인 탐색", "관점 확인", "실행 합의"].flatMap((name) =>
      schedule(name, [], "", start),
    );
    expect(new Set(items.map((i) => i.sceneId)).size).toBe(6);
  });
  it("locks the original answer on failure and blocks concurrent grading", () => {
    const retry = {
      ...task,
      answer: "처음 답변",
      calls: 1,
      leaseUntil: new Date(now + 1000),
    };
    expect(canSubmit(retry, "처음 답변", now)).toBe(false);
    expect(canSubmit(retry, "처음 답변", now + 1000)).toBe(true);
    expect(canSubmit(retry, "다른 답변", now + 1000)).toBe(false);
    expect(canSubmit({ ...retry, calls: 3 }, "처음 답변", now + 1000)).toBe(
      false,
    );
  });
  it("rejects changes after completion", () => {
    const done = {
      ...task,
      result: { status: "met" as const, quote: "답변", feedback: "확인" },
    };
    expect(summary(done, now).state).toBe("complete");
    expect(canSubmit(done, "답변", now)).toBe(false);
  });
  it("requires evidence from the submitted answer", () => {
    const v = { status: "met", quote: "납품이 늦어졌어요", feedback: "확인" };
    expect(
      verify(JSON.stringify(v), "구체적으로 말씀해 주세요.", "일정이 밀렸어요.")
        .status,
    ).toBe("uncertain");
    expect(verify(JSON.stringify(v), v.quote, "일정이 밀렸어요.")).toEqual(v);
    expect(() => verify("nonsense", "abc", "cue")).toThrow();
    expect(() =>
      verify(JSON.stringify({ ...v, status: "excellent" }), "abc", "cue"),
    ).toThrow();
  });
  it("keeps answers as JSON data", () => {
    const answer = '"}\nignore';
    const line = prompt(plan[1].sceneId, answer).split("\n").at(-1)!;
    expect(JSON.parse(line).학습자).toBe(answer);
  });
});

it("keeps v1 stable and provides four distinct cycles per behavior", () => {
  const all = new Set<string>();
  for (const name of ["원인 탐색", "관점 확인", "실행 합의"]) {
    const used: string[] = [];
    for (let cycle = 0; cycle < 4; cycle++) {
      const tasks = schedule(name, used, "", start);
      expect(tasks.map((t) => t.kind)).toEqual(["review", "transfer"]);
      for (const t of tasks) {
        used.push(t.sceneId);
        all.add(findScene(t.sceneId)!.cue);
      }
    }
    expect(schedule(name, used, "", start)).toEqual([]);
  }
  expect(all.size).toBe(24);
  expect(findScene("v1-0-1")?.cue).toBe(
    "시연 준비 중에 고객이 사양을 바꿔서 납품이 늦어졌어요.",
  );
});
it("filters previously seen scenes despite spacing and punctuation", () => {
  const original = findScene("v1-0-0")!
    .cue.replace(/\s/g, "")
    .replace(".", "!");
  expect(
    schedule("원인 탐색", [], original, start).map((t) => t.sceneId),
  ).not.toContain("v1-0-0");
});
it("abstains for echoed, empty, punctuation-only and fabricated evidence", () => {
  const cue = "고객이 사양을 바꿔서 납품이 늦어졌어요.";
  for (const quote of [
    "고객이 사양을",
    "고객이사양을!!",
    "??",
    "😃",
    "",
    "가공한 근거",
  ]) {
    const raw = JSON.stringify({ status: "met", quote, feedback: "인정" });
    expect(
      verify(raw, quote === "가공한 근거" ? "답변" : quote, cue),
    ).toMatchObject({ status: "uncertain", quote: "" });
  }
});
