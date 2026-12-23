import { createHash } from "node:crypto";
import { z } from "zod";

const label = z.string().trim().min(1).max(250);
const dim = z
  .object({
    key: label,
    name: label,
    minScore: z.number().finite(),
    maxScore: z.number().finite(),
    scoringRubric: z
      .array(
        z.object({
          score: z.number(),
          label: z.string(),
          description: z.string(),
          behaviorAnchor: z.string().optional(),
        }),
      )
      .nullish(),
  })
  .refine((d) => d.maxScore > d.minScore);
const source = z.object({
  id: label,
  run: label,
  scenario: label,
  title: z.string(),
  version: z.string().nullable(),
  rubric: z.object({
    id: label,
    version: z.union([z.string(), z.number()]),
    dimensions: z.array(dim).min(1).max(60),
  }),
  model: z.object({
    model: label,
    provider: z.string().optional(),
    inputHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    language: z.string().optional(),
  }),
  turns: z
    .array(z.object({ sender: z.enum(["user", "ai"]), message: z.string() }))
    .min(1),
  scores: z.array(z.object({ category: label, score: z.number().finite() })),
  details: z.unknown(),
  prompt: z.unknown(),
});
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export function snapshot(input: unknown) {
  const parsed = source.safeParse(input);
  if (!parsed.success) return null;
  const r = parsed.data;
  const dims = r.rubric.dimensions;
  if (
    !r.turns.some((t) => t.sender === "user" && t.message.trim()) ||
    new Set(dims.map((d) => d.key)).size !== dims.length ||
    r.scores.length !== dims.length
  )
    return null;
  const grades: number[] = [];
  for (const d of dims) {
    const score = r.scores.find((s) => s.category === d.key)?.score;
    if (score == null || score < d.minScore || score > d.maxScore) return null;
    grades.push(score);
  }
  const revision = hash(r);
  const group = hash([
    r.scenario,
    r.version,
    r.rubric,
    (r.prompt as any)?.dimensions,
    r.model.provider,
    r.model.model,
    r.model.language,
  ]);
  return { ...r, dims, grades, revision, group };
}
export type Case = NonNullable<ReturnType<typeof snapshot>>;
const rating = z
  .object({
    key: label,
    score: z.number().finite(),
    turn: z.number().int().nonnegative(),
  })
  .strict();
export type Rating = z.infer<typeof rating>;
export function validateRatings(c: Case, input: unknown) {
  const x = z.array(rating).length(c.dims.length).safeParse(input);
  if (!x.success) return null;
  for (const [i, r] of x.data.entries()) {
    const d = c.dims[i],
      t = c.turns[r.turn];
    if (
      r.key !== d.key ||
      r.score < d.minScore ||
      r.score > d.maxScore ||
      !t ||
      t.sender !== "user" ||
      !t.message.trim()
    )
      return null;
  }
  return x.data;
}
export function evidence(c: Case, key: string) {
  if (!Array.isArray(c.details)) return null;
  const entries = c.details.find((d) => d?.category === key)?.evidence;
  if (!Array.isArray(entries)) return null;
  for (const e of entries) {
    const t = c.turns[e?.turnIndex];
    if (
      e?.isSystemFallback ||
      !Number.isInteger(e?.turnIndex) ||
      t?.sender !== "user" ||
      typeof e.quote !== "string" ||
      e.quote.trim().length < 4 ||
      !t.message.includes(e.quote)
    )
      continue;
    return e.turnIndex as number;
  }
  return null;
}
export type Panel = { c: Case; humans: Rating[][]; repeats: Rating[][] };
const mean = (a: number[]) => a.reduce((n, v) => n + v, 0) / a.length;
const rounded = (a: number[]) =>
  a.length ? Math.round(mean(a) * 100) / 100 : null;

// Lin concordance using empirical moments. Withhold for small or constant samples.
export function concordance(x: number[], y: number[]) {
  if (
    x.length < 10 ||
    x.length !== y.length ||
    new Set(x).size < 2 ||
    new Set(y).size < 2
  )
    return null;
  const mx = mean(x),
    my = mean(y);
  const vx = mean(x.map((v) => (v - mx) ** 2)),
    vy = mean(y.map((v) => (v - my) ** 2));
  const cov = mean(x.map((v, i) => (v - mx) * (y[i] - my)));
  return Number(((2 * cov) / (vx + vy + (mx - my) ** 2)).toFixed(3));
}
// Each report contributes once per dimension, regardless of the number of raters.
export function metrics(panels: Panel[]) {
  const groups = new Map<string, Panel[]>();
  for (const p of panels) {
    if (!p.humans.length) continue;
    const list = groups.get(p.c.group) ?? [];
    list.push(p);
    groups.set(p.c.group, list);
  }
  return [...groups].flatMap(([group, list]) => {
    const first = list[0].c;
    return first.dims.map((d, i) => {
      const signed: number[] = [],
        inter: number[] = [],
        exact: number[] = [],
        repeat: number[] = [];
      const scale = 100 / (d.maxScore - d.minScore);
      for (const { c, humans, repeats } of list) {
        const h = humans.map((a) => a[i].score);
        signed.push((c.grades[i] - mean(h)) * scale);
        const gaps = h.flatMap((n, k) =>
          h.slice(k + 1).map((m) => Math.abs(n - m) * scale),
        );
        if (gaps.length) {
          inter.push(mean(gaps));
          exact.push(mean(gaps.map((v) => (v === 0 ? 100 : 0))));
        }
        if (repeats.length)
          repeat.push(
            mean(
              repeats.map((a) => Math.abs(a[i].score - c.grades[i]) * scale),
            ),
          );
      }
      return {
        group,
        key: d.key,
        dimension: d.name,
        title: first.title,
        version: first.rubric.version,
        model: first.model.model,
        n: list.length,
        ccc: concordance(
          list.map((p) => p.c.grades[i]),
          list.map((p) => mean(p.humans.map((h) => h[i].score))),
        ),
        mae: rounded(signed.map(Math.abs)),
        bias: rounded(signed),
        paired: inter.length,
        humanGap: rounded(inter),
        exact: rounded(exact),
        repeated: repeat.length,
        repeatGap: rounded(repeat),
      };
    });
  });
}
