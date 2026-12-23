import { protectedRoleplay } from "./roleplayMode";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { coachGatewayUsage as usage } from "@shared/schema";
import { db } from "../../storage/db";

const label = z.string().trim().min(1).max(160);
const rate = z.number().finite().min(0).max(100000);
const target = z
  .object({
    alias: label,
    destination: z.enum(["internal", "external"]),
    model: label,
    endpoint: z
      .string()
      .url()
      .refine((value) => {
        try {
          const url = new URL(value);
          return (
            url.protocol === "https:" &&
            !url.username &&
            !url.password &&
            !url.search &&
            !url.hash
          );
        } catch {
          return false;
        }
      }),
    keyEnv: z.string().regex(/^COACH_KEY_[A-Z0-9_]+$/),
    inputUsdPerMillion: rate,
    outputUsdPerMillion: rate,
  })
  .strict();
const config = z
  .object({
    targets: z.array(target),
    organizations: z.array(
      z
        .object({
          org: label,
          mode: z.enum(["internal-only", "approved"]),
          conversation: label.optional(),
          feedback: label.optional(),
          replay: label,
          evaluation: label,
          monthlyCalls: z.number().int().min(0).max(100000000),
        })
        .strict(),
    ),
  })
  .strict();

type Feature = "replay" | "evaluation" | "conversation" | "feedback";
type Message = { role: "system" | "user" | "assistant"; content: string };
const failure = (status = 503) =>
  Object.assign(new Error("Coach gateway unavailable"), { status });
function policy(org: string) {
  const raw = process.env.COACH_GATEWAY_CONFIG;
  const enabled = process.env.COACH_GATEWAY_ENABLED;
  if (
    protectedRoleplay() &&
    (process.env.ROLEPLAY_GATEWAY_ENABLED !== "true" || enabled !== "true")
  )
    throw failure();
  if (raw === undefined && (enabled === undefined || enabled === "false"))
    return null;
  if (enabled !== "true" || !raw) throw failure();
  let data: z.infer<typeof config>;
  try {
    data = config.parse(JSON.parse(raw));
  } catch {
    throw failure();
  }
  const rows = data.organizations.filter((r) => r.org === org);
  if (rows.length !== 1) throw failure(403);
  const row = rows[0];
  function resolve(feature: Feature) {
    const matches = data.targets.filter((t) => t.alias === row[feature]);
    if (matches.length !== 1) throw failure();
    const t = matches[0];
    if (row.mode === "internal-only" && t.destination !== "internal")
      throw failure(403);
    if (!process.env[t.keyEnv]?.trim()) throw failure();
    return t;
  }
  return {
    conversation: protectedRoleplay() ? resolve("conversation") : null,
    feedback: protectedRoleplay() ? resolve("feedback") : null,
    mode: row.mode,
    monthlyCalls: row.monthlyCalls,
    replay: resolve("replay"),
    evaluation: resolve("evaluation"),
  };
}

export function redact(text: string) {
  let count = 0;
  const value = text.replace(
    /(?<![\w.+%-])[\w.+%-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:\d{6}[- ]?[1-8]\d{6}|(?:\d[ -]?){12,18}\d|(?:\+82[ .-]?0?|0)(?:1[016789]|2|[3-6]\d|70)[ .-]?\d{3,4}[ .-]?\d{4})(?!\d)/gi,
    () => {
      count++;
      return "[MASKED]";
    },
  );
  return { value, count };
}

export function prepareGateway(
  org: string,
  feature: Feature,
  messages: Message[],
) {
  const p = policy(org);
  if (!p) return null;
  const t = p[feature];
  if (!t) throw failure();
  let masked = 0;
  const clean = messages.map(({ role, content }) => {
    const { value, count } = redact(content);
    masked += count;
    return { role, content: value };
  });
  const body = JSON.stringify({
    model: t.model,
    messages: clean,
    max_tokens: feature === "feedback" ? 4096 : 800,
  });
  if (Buffer.byteLength(body) > 128000) throw failure(413);
  return {
    org,
    feature,
    t,
    body,
    masked,
    id: randomUUID(),
    limit: p.monthlyCalls,
  };
}
type Job = NonNullable<ReturnType<typeof prepareGateway>>;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const monthStart = sql`date_trunc('month',statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`;
const currentMonth = (org: string) =>
  and(eq(usage.org, org), sql`${usage.startedAt} >= ${monthStart}`);

// Reserve inside the same transaction as the learner's claim. Never hold locks over HTTP.
export async function reserveGateway(tx: Tx, job: Job) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('coach-gateway'),hashtext(${job.org}))`,
  );
  const [row] = await tx
    .select({
      calls: sql<number>`count(*)::int`,
      at: sql<Date>`statement_timestamp()`,
    })
    .from(usage)
    .where(currentMonth(job.org));
  if (row.calls >= job.limit) throw failure(429);
  await tx.insert(usage).values({
    id: job.id,
    org: job.org,
    feature: job.feature,
    model: job.t.model,
    destination: job.t.destination,
    masked: job.masked,
    startedAt: row.at,
  });
}

const tokens = z.number().int().min(0).max(100000000);
const meter = z.object({ prompt_tokens: tokens, completion_tokens: tokens });
export async function dispatchGateway(job: Job) {
  const { t, id, body } = job;
  const where = and(eq(usage.id, id), eq(usage.state, "pending"));
  try {
    const key = process.env[t.keyEnv]?.trim();
    if (!key) throw failure();
    const response = await fetch(t.endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body,
      signal: AbortSignal.timeout(85000),
    });
    if (!response.ok) throw failure();
    const json = await response.json();
    const content = json?.choices?.[0]?.message?.content;
    const ok =
      typeof content === "string" &&
      !!content.trim() &&
      content.length <= 16000;
    const measured = meter.safeParse(json?.usage);
    const m = measured.success ? measured.data : null;
    await db
      .update(usage)
      .set({
        state: ok ? "success" : "failed",
        inputTokens: m?.prompt_tokens ?? null,
        outputTokens: m?.completion_tokens ?? null,
        costUsd: m
          ? (
              (m.prompt_tokens * t.inputUsdPerMillion +
                m.completion_tokens * t.outputUsdPerMillion) /
              1000000
            ).toFixed(9)
          : null,
      })
      .where(where);
    if (!ok) throw failure();
    return redact(content).value;
  } catch {
    await db
      .update(usage)
      .set({ state: "failed" })
      .where(where)
      .catch(() => {});
    throw failure();
  }
}

export async function gatewayReport(org: string) {
  const p = policy(org);
  if (!p) return null;
  const rows = await db
    .select({
      feature: usage.feature,
      model: usage.model,
      destination: usage.destination,
      calls: sql<number>`count(*)::int`,
      failed: sql<number>`count(*) filter(where state='failed')::int`,
      pending: sql<number>`count(*) filter(where state='pending')::int`,
      masked: sql<number>`sum(masked)::int`,
      unpriced: sql<number>`count(*) filter(where cost_usd is null)::int`,
      tokens: sql<string>`coalesce(sum(input_tokens::bigint+output_tokens),0)::text`,
      usd: sql<string>`coalesce(sum(cost_usd),0)::text`,
    })
    .from(usage)
    .where(currentMonth(org))
    .groupBy(usage.feature, usage.model, usage.destination);
  const describe = (t: typeof p.replay) => ({
    model: t.model,
    destination: t.destination,
  });
  return {
    ...(p.conversation && p.feedback
      ? {
          conversation: describe(p.conversation),
          feedback: describe(p.feedback),
        }
      : {}),
    mode: p.mode,
    monthlyCalls: p.monthlyCalls,
    replay: describe(p.replay),
    evaluation: describe(p.evaluation),
    rows,
  };
}
