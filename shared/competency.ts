import { z } from "zod";
import type { Skill } from "./skillsCoach";

export const columns = [
  "scenario",
  "job",
  "grade",
  "competency",
  "key",
  "name",
  "goal",
  "example",
  "target",
  "weight",
  "practice",
] as const;
export const headers = [
  "시나리오ID",
  "직무",
  "직급",
  "역량",
  "평가키",
  "스킬",
  "행동지표",
  "예시",
  "목표(%)",
  "가중치",
  "복습유형",
];
const short = z.string().trim().min(1).max(128);
const line = z.string().trim().min(1).max(500);
export const practiceTypes = [
  "원인 탐색",
  "관점 확인",
  "실행 합의",
  "없음",
] as const;
export const competencyRow = z
  .object({
    scenario: short,
    job: short,
    grade: short,
    competency: short,
    key: short,
    name: short,
    goal: line,
    example: line,
    target: z.number().positive().max(100),
    weight: z.number().positive().max(100),
    practice: z.enum(practiceTypes),
  })
  .strict();
export type CompetencyRow = z.infer<typeof competencyRow>;
export type Binding = {
  org: string;
  scenario: string;
  version: number;
  skills: Skill[];
};
export type Choice = {
  scenario: string;
  title: string;
  key: string;
  label: string;
};
export type Revision = {
  id: string;
  version: number;
  title: string;
  rows: CompetencyRow[];
  base: number;
  publishedAt: string | null;
  mine: boolean;
};
export type StudioData = {
  choices: Choice[];
  revisions: Revision[];
  canPublish: boolean;
};
export const draftSchema = z
  .object({
    title: short,
    base: z.number().int().nonnegative(),
    rows: z.array(competencyRow).min(1).max(500),
  })
  .strict();
export function issues(rows: CompetencyRow[], choices: Choice[]) {
  const known = new Set(
    choices.map((c) => JSON.stringify([c.scenario, c.key])),
  );
  const seen = new Set<string>();
  const groups = new Map<string, string>();
  const errors: string[] = [];
  rows.forEach((r, i) => {
    const id = JSON.stringify([r.scenario, r.key]);
    const group = JSON.stringify([r.job, r.grade]);
    if (!known.has(id))
      errors.push(`${i + 1}행 · 시나리오에 연결된 평가키를 확인하세요.`);
    if (seen.has(id))
      errors.push(`${i + 1}행 · 시나리오와 평가키가 중복됩니다.`);
    if (groups.has(r.scenario) && groups.get(r.scenario) !== group)
      errors.push(`${i + 1}행 · 같은 시나리오의 직무와 직급을 통일하세요.`);
    seen.add(id);
    groups.set(r.scenario, group);
  });
  return errors;
}
export function bind(
  org: string,
  scenario: string,
  model: { version: number; rows: CompetencyRow[] },
): Binding | null {
  const skills = model.rows
    .filter((r) => r.scenario === scenario)
    .map(({ scenario: _, ...r }) => ({
      ...r,
      frameworkVersion: model.version,
    }));
  return skills.length
    ? { org, scenario, version: model.version, skills }
    : null;
}
export function approvalError(
  draft: { base: number; author: string; publishedAt: Date | null },
  user: string,
  live: number,
) {
  if (draft.publishedAt) return "이미 게시한 버전입니다.";
  if (draft.author === user) return "작성자와 다른 관리자가 승인해야 합니다.";
  if (draft.base !== live) return "최신 게시본에서 새 초안을 작성하세요.";
  return null;
}
