import { expect, it } from "vitest";
import {
  impact,
  type Row,
  type Program,
} from "../../server/services/enterprise/impact";
import { brief, developmentSteps } from "../../shared/hrdImpact";
const d = (n: number) => new Date(n * 1000);
const goal = {
  key: "listen",
  name: "경청",
  grade: "L1",
  job: "Sales",
  target: 90,
};
const p: Program = {
  id: "p",
  title: "feedback",
  beforeFrom: d(1),
  start: d(10),
  end: d(20),
  afterUntil: d(30),
  targets: [goal],
  cost: 100,
  benefit: 140,
};
function attempt(i: number, time: number, score: number): Row {
  return {
    id: i + "-" + time,
    owner: "private-" + i,
    job: "Sales",
    grade: "L1",
    department: i < 5 ? "A" : "B",
    at: d(time),
    started: d(time),
    scenarioVersion: "v1",
    persona: "sales",
    difficulty: 1,
    mode: "text",
    language: "ko",
    model: "m",
    rubric: "r",
    version: 1,
    scores: [{ category: "listen", score, maxScore: 5 }],
  };
}
const sample = (n = 5) =>
  Array.from({ length: n }, (_, i) => [
    attempt(i, 1, 2),
    attempt(i, 20, 4),
  ]).flat();
it("counts each learner once using the latest comparable observation", () => {
  const rows = [
    attempt(0, 24, 1),
    ...sample(),
    attempt(0, 3, 3),
    attempt(1, 10, 5),
    attempt(2, 30, 5),
  ];
  const r = impact(p, rows);
  expect(r.cells[0]).toMatchObject({
    n: 5,
    before: 44,
    after: 68,
    change: 24,
    gap: 22,
    improved: 80,
  });
  expect(impact(p, rows.reverse())).toEqual(r);
  expect(JSON.stringify(r)).not.toContain("private-");
  expect(brief(r)).toContain("경청입니다. 목표까지 22점");
  expect(r.finance?.roi).toBe(40);
});
it("suppresses small groups and a single complementary group per axis", () => {
  expect(impact(p, sample(4))).toMatchObject({ cells: [], finance: null });
  expect(
    impact(p, sample(6)).cells.filter((c) => c.axis === "department"),
  ).toHaveLength(0);
  expect(
    impact(p, sample(10)).cells.filter((c) => c.axis === "department"),
  ).toHaveLength(2);
});
it("rejects incomparable pairs, malformed data and attempts spanning training", () => {
  for (const patch of [
    { model: null },
    { version: 2 },
    { scenarioVersion: "v2" },
    { rubric: "b" },
    { persona: "x" },
    { language: "en" },
    { difficulty: 2 },
    { mode: "audio" },
    { started: d(19) },
    { scores: [{ category: "listen", score: 6, maxScore: 5 }] },
    { scores: [{ category: "listen", score: 4, maxScore: 10 }] },
  ]) {
    const rows = sample();
    Object.assign(rows[1], patch);
    expect(impact(p, rows).cells).toEqual([]);
  }
});
it("withholds partial targets and distinguishes absent from zero benefits", () => {
  const rows = sample();
  rows[0].grade = rows[1].grade = "L2";
  expect(impact(p, rows).cells[0]).toMatchObject({ target: null, gap: null });
  expect(impact({ ...p, benefit: null }, rows).finance).toBeNull();
  expect(impact({ ...p, benefit: 0 }, rows).finance?.roi).toBe(-100);
  expect(() => impact({ ...p, targets: [goal, goal] }, rows)).toThrow();
});
it("suggests up to three personal priorities from the latest coaching scores", () => {
  const skills = [1, 2, 3, 4, 5].map((i) => ({
    ...goal,
    name: String(i),
    title: "practice",
    weight: i === 4 ? 10 : 1,
    goal: "goal",
    example: "example",
    version: 1,
    observations: [{ runId: "x", date: "today", score: i, max: 5 }],
  }));
  expect(developmentSteps(skills).map((x) => x.name)).toEqual(["4", "1", "2"]);
  expect(developmentSteps([])).toEqual([]);
});
