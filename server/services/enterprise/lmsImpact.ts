import { z } from "zod";
import { impact, minimum, parseTargets, type Program, type Row } from "./impact";

const label = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
const uuid = z
  .string()
  .uuid()
  .transform((v) => v.toLowerCase());
const code = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const time = z
  .string()
  .datetime({ offset: true })
  .transform((v) => new Date(v))
  .refine((d) => Number.isFinite(+d));
const days = z.number().int().min(1).max(365);
const config = z
  .object({
    org: label,
    tenant: uuid,
    origin: z
      .string()
      .url()
      .refine((s) => s.startsWith("https://") && new URL(s).origin === s),
    mappings: z
      .array(
        z
          .object({
            id: code,
            offering: code,
            scenario: label,
            title: label,
            beforeDays: days,
            afterDays: days,
            targets: z.array(z.unknown()).min(1).max(500),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
const member = z
  .object({
    objectId: uuid,
    completedAt: time,
    department: label,
    grade: label,
    job: label,
  })
  .strict();
const snapshot = z
  .object({
    version: z.literal(1),
    tenant: uuid,
    offering: code,
    complete: z.literal(true),
    start: time,
    end: time,
    completions: z.array(member).max(10000),
  })
  .strict();
type Config = z.infer<typeof config>;
type Mapping = Config["mappings"][number];
export type Assessment = Omit<Row, "department" | "grade" | "job"> & {
  objectId: string;
};
const unavailable = () =>
  Object.assign(Error("LMS analysis unavailable"), { status: 503 });

export function lmsConfig(org: string) {
  const {
    HRD_IMPACT_SOURCE: source,
    HRD_LMS_CONFIG: raw,
    HRD_LMS_TOKEN: token,
  } = process.env;
  if (source === undefined && raw === undefined && token === undefined)
    return null;
  try {
    if (source !== "lms" || !raw || !token || !/^[!-~]+$/.test(token))
      throw Error();
    const c = config.parse(JSON.parse(raw));
    if (new Set(c.mappings.map((m) => m.id)).size !== c.mappings.length)
      throw Error();
    if (c.org !== org) return { ...c, mappings: [], token: "" };
    return { ...c, token };
  } catch {
    throw unavailable();
  }
}

async function readSnapshot(c: Config & { token: string }, m: Mapping) {
  const r = await fetch(
    c.origin + "/v1/offerings/" + m.offering + "/completions",
    {
      method: "GET",
      headers: {
        Authorization: "Bearer " + c.token,
        Accept: "application/json",
      },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    },
  );
  if (
    r.status !== 200 ||
    !r.body ||
    r.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
      "application/json"
  ) {
    await r.body?.cancel();
    throw Error();
  }
  const reader = r.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0,
    body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 4 * 1024 * 1024) throw Error();
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  const data = snapshot.parse(JSON.parse(body + decoder.decode()));
  const { start, end } = data;
  if (
    data.tenant !== c.tenant ||
    data.offering !== m.offering ||
    !(start < end)
  )
    throw Error();
  const people = new Map<string, z.infer<typeof member>>();
  for (const person of data.completions) {
    if (
      people.has(person.objectId) ||
      person.completedAt < start ||
      person.completedAt >= end
    )
      throw Error();
    people.set(person.objectId, person);
  }
  const program: Program = {
    id: m.id,
    title: m.title,
    start,
    end,
    beforeFrom: new Date(+start - m.beforeDays * 86400000),
    afterUntil: new Date(+end + m.afterDays * 86400000),
    targets: m.targets,
    cost: null,
    benefit: null,
  };
  return { program, people };
}

// Server operator check. Never return the roster, credentials or upstream error.
export async function checkLms(org: string, liveId?: string) {
  const c = lmsConfig(org);
  if (!c?.mappings.length) throw unavailable();
  try {
    for (const m of c.mappings) parseTargets(m.targets);
    if (liveId === undefined) return { config: "ok", connector: "unchecked" };
    const selected = c.mappings.find((m) => m.id === liveId);
    if (!selected) throw Error();
    await readSnapshot(c, selected);
    return { config: "ok", connector: "ok" };
  } catch {
    throw unavailable();
  }
}

// Call only after the server has scoped scenarios to the active reviewer.
export async function lmsImpact(
  c: Config & { token: string },
  allowed: Set<string>,
  selected: string | undefined,
  read: (
    scenario: string,
    tenant: string,
    program: Program,
  ) => Promise<Assessment[]>,
) {
  const mappings = c.mappings.filter((m) => allowed.has(m.scenario));
  const choices = mappings.map(({ id, title }) => ({ id, title }));
  const m =
    selected === undefined
      ? mappings[0]
      : mappings.find((x) => x.id === selected);
  if (!m) return { source: "lms", choices, report: null };
  try {
    parseTargets(m.targets);
    const { program, people } = await readSnapshot(c, m);
    // A smaller roster can never produce a publishable cell.
    const rows = people.size >= minimum ? await read(m.scenario, c.tenant, program) : [];
    const owners = new Map<string, string>();
    const objects = new Map<string, string>();
    const paired = rows.flatMap(({ objectId, ...row }) => {
      const id = objectId.toLowerCase();
      const person = people.get(id);
      if (!person) return [];
      // Multiple attempts are valid. Ambiguous links can inflate n or mix learners.
      if (
        (owners.has(id) && owners.get(id) !== row.owner) ||
        (objects.has(row.owner) && objects.get(row.owner) !== id)
      ) throw Error();
      owners.set(id, row.owner);
      objects.set(row.owner, id);
      const { department, grade, job } = person;
      return [{ ...row, department, grade, job }];
    });
    return { source: "lms", choices, report: impact(program, paired) };
  } catch {
    throw unavailable();
  }
}
