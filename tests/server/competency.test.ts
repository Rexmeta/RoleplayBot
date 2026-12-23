import { it, expect } from "vitest";
import {
  bind,
  approvalError,
  draftSchema,
  issues,
  headers,
  columns,
  type CompetencyRow,
} from "../../shared/competency";
import {
  template,
  parseCells,
} from "../../client/src/components/competency/workbook";
const row: CompetencyRow = {
  scenario: "s1",
  job: "영업",
  grade: "팀장",
  competency: "성과관리",
  key: "a",
  name: "원인 탐색",
  goal: "원인 질문",
  example: "어떤 문제가 있었나요?",
  target: 80,
  weight: 10,
  practice: "원인 탐색",
};
const choices = ["a", "b"].map((key) => ({
  key,
  scenario: "s1",
  title: "성과면담",
  label: key,
}));
it("rejects unknown dimensions, duplicates and ambiguous audiences", () => {
  expect(issues([row], choices)).toEqual([]);
  expect(issues([row, row], choices)).toHaveLength(1);
  expect(issues([{ ...row, scenario: "foreign" }], choices)).toHaveLength(1);
  expect(
    issues([row, { ...row, key: "b", grade: "임원" }], choices),
  ).toHaveLength(1);
});
it("checks numeric ranges, content and unexpected fields", () => {
  for (const patch of [
    { target: 0 },
    { weight: 101 },
    { example: " " },
    { org: "A" },
    { practice: "임의" },
  ])
    expect(
      draftSchema.safeParse({
        title: "리더",
        base: 0,
        rows: [{ ...row, ...patch }],
      }).success,
    ).toBe(false);
});
it("pins the model even when the next version changes", () => {
  const model = { version: 1, rows: [{ ...row }] };
  const first = bind("o", "s1", model);
  model.version++;
  model.rows[0].target = 91;
  expect(first?.skills[0]).toMatchObject({ frameworkVersion: 1, target: 80 });
  expect(bind("o", "s1", model)?.skills[0].target).toBe(91);
  expect(bind("o", "other", model)).toBeNull();
});
it("requires a distinct approver and a current unpublished draft", () => {
  const draft = { base: 2, author: "a", publishedAt: null };
  expect(approvalError(draft, "a", 2)).toBeTruthy();
  expect(approvalError(draft, "b", 3)).toBeTruthy();
  expect(
    approvalError({ ...draft, publishedAt: new Date() }, "b", 2),
  ).toBeTruthy();
  expect(approvalError(draft, "b", 2)).toBeNull();
});
it("round trips Korean headers and rejects invalid sheets", () => {
  expect(
    parseCells(
      template([row])
        .split("\r\n")
        .map((l) => l.split("\t")),
    ),
  ).toEqual([row]);
  expect(() => parseCells([headers, ["incomplete"]])).toThrow();
  expect(() => parseCells([columns.slice(), []])).toThrow();
  expect(template([{ ...row, example: "=1+1" }])).toContain("'=1+1");
});
