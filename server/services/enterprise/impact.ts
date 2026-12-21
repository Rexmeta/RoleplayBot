import { z } from "zod";
import type { Cell, Impact } from "../../../shared/hrdImpact";
const text = z.string().trim().min(1).max(150);
const target = z
  .object({
    key: text,
    name: text,
    job: text,
    grade: text,
    target: z.number().positive().max(100),
  })
  .strict();
const targets = z.array(target).min(1).max(500);
export const minimum = 5;
export type Program = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  beforeFrom: Date;
  afterUntil: Date;
  targets: unknown;
  cost: number | null;
  benefit: number | null;
};
export type Row = {
  id: string;
  owner: string;
  department: string;
  grade: string;
  job: string;
  at: Date;
  started: Date;
  scenarioVersion: string | null;
  persona: string;
  difficulty: number;
  mode: string;
  language: string | null;
  model: string | null;
  rubric: string | null;
  version: number | null;
  scores: unknown;
};
const point = z
  .object({
    category: text,
    score: z.number().finite().nonnegative(),
    maxScore: z.number().finite().positive(),
  })
  .refine((s) => s.score <= s.maxScore);
const round = (n: number) => Math.round(n * 10) / 10;
const mean = (ns: number[]) => ns.reduce((sum, n) => sum + n, 0) / ns.length;
type Item = {
  row: Row;
  value: number;
  target: number | null;
  key: string;
  name: string;
};
type Pair = { pre: Item; post: Item };
const tuple = (...values: unknown[]) => JSON.stringify(values);

export function parseTargets(input: unknown) {
  const rules = targets.parse(input);
  const names = new Map<string, string>(),
    goals = new Map<string, number>();
  for (const rule of rules) {
    const key = tuple(rule.key, rule.job, rule.grade);
    if (
      goals.has(key) ||
      (names.has(rule.key) && names.get(rule.key) !== rule.name)
    )
      throw Error("Conflicting program targets");
    names.set(rule.key, rule.name);
    goals.set(key, rule.target);
  }
  return { names, goals };
}

export function impact(p: Program, rows: Row[]): Impact {
  const { names, goals } = parseTargets(p.targets);
  const attempts = new Map<string, { pre?: Item; post?: Item }>();
  const newer = (a: Item, b: Item) =>
    a.row.at > b.row.at || (+a.row.at === +b.row.at && a.row.id > b.row.id);
  for (const row of rows) {
    if (
      !row.scenarioVersion ||
      !row.model ||
      !row.rubric ||
      row.version == null ||
      !row.language ||
      !row.persona ||
      row.at < row.started
    )
      continue;
    const period =
      row.started >= p.beforeFrom && row.at < p.start
        ? "pre"
        : row.started >= p.end && row.at < p.afterUntil
          ? "post"
          : null;
    if (!period) continue;
    const parsed = z.array(point).safeParse(row.scores);
    if (
      !parsed.success ||
      new Set(parsed.data.map((x) => x.category)).size !== parsed.data.length
    )
      continue;
    for (const s of parsed.data) {
      const name = names.get(s.category);
      if (!name) continue;
      const k = tuple(
        row.owner,
        row.scenarioVersion,
        row.persona,
        row.difficulty,
        row.mode,
        row.language,
        row.model,
        row.rubric,
        row.version,
        s.category,
        s.maxScore,
      );
      const record = attempts.get(k) ?? {};
      const item = {
        row,
        key: s.category,
        name,
        value: (s.score / s.maxScore) * 100,
        target: goals.get(tuple(s.category, row.job, row.grade)) ?? null,
      };
      const old = record[period];
      if (!old || newer(item, old)) record[period] = item;
      attempts.set(k, record);
    }
  }
  const unique = new Map<string, Pair>();
  for (const { pre, post } of attempts.values()) {
    if (
      !pre ||
      !post ||
      pre.row.job !== post.row.job ||
      pre.row.grade !== post.row.grade ||
      pre.row.department !== post.row.department
    )
      continue;
    const k = tuple(post.row.owner, post.key);
    const old = unique.get(k);
    if (!old || newer(post, old.post)) unique.set(k, { pre, post });
  }
  const cells: Cell[] = [];
  for (const [key, name] of names) {
    const sample = [...unique.values()].filter((x) => x.post.key === key);
    if (sample.length < minimum) continue;
    for (const axis of ["all", "department", "grade", "job"] as const) {
      const groups = new Map<string, Pair[]>();
      for (const pair of sample) {
        const label = axis === "all" ? "조직 전체" : pair.post.row[axis];
        const group = groups.get(label) ?? [];
        group.push(pair);
        groups.set(label, group);
      }
      // Suppress a complementary group so a single hidden cell cannot be recovered by subtraction.
      const ordered = [...groups.entries()].sort(
        (a, b) => a[1].length - b[1].length || a[0].localeCompare(b[0]),
      );
      const hidden = ordered.filter(([, g]) => g.length < minimum).length;
      for (const [label, g] of ordered.slice(hidden === 1 ? 2 : hidden)) {
        const after = mean(g.map((x) => x.post.value)),
          before = mean(g.map((x) => x.pre.value));
        const t = g.every((x) => x.post.target !== null)
          ? mean(g.map((x) => x.post.target!))
          : null;
        cells.push({
          axis,
          label,
          key,
          name,
          n: g.length,
          before: round(before),
          after: round(after),
          change: round(after - before),
          target: t === null ? null : round(t),
          gap: t === null ? null : round(t - after),
          improved: round(
            (100 * g.filter((x) => x.post.value > x.pre.value).length) /
              g.length,
          ),
        });
      }
    }
  }
  const { cost, benefit } = p;
  const finance =
    cells.length &&
    cost !== null &&
    cost > 0 &&
    benefit !== null &&
    benefit >= 0
      ? { cost, benefit, roi: round((100 * (benefit - cost)) / cost) }
      : null;
  return {
    id: p.id,
    title: p.title,
    start: p.start.toISOString(),
    end: p.end.toISOString(),
    beforeFrom: p.beforeFrom.toISOString(),
    afterUntil: p.afterUntil.toISOString(),
    minimum,
    cells,
    finance,
  };
}
