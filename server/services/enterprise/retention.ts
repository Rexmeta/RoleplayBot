import { createHmac } from "node:crypto";
import { z } from "zod";
import { pool } from "../../storage/db";
const days = z.number().int().min(1).max(36500);
const policy = z
  .object({
    org: z.string().trim().min(1),
    learning: days,
    assessment: days,
    since: z.string().datetime(),
    mode: z.enum(["preview", "execute"]),
    holds: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type Policy = z.infer<typeof policy>;
export function policies() {
  const raw = process.env.ENTERPRISE_RETENTION;
  if (raw === undefined) return [];
  try {
    const list = z.array(policy).parse(JSON.parse(raw));
    if (new Set(list.map((p) => p.org)).size !== list.length) throw Error();
    return list;
  } catch {
    throw Error("Invalid retention configuration");
  }
}
export async function managed(id: string, org?: string | null) {
  const p = policies().find((x) => x.org === org);
  if (!p) return false;
  const rows = await pool.query(
    "select 1 from privacy_runs where org=$1 and id=$2 and finished >= $3::timestamptz",
    [p.org, id, p.since],
  );
  return !!rows.rowCount;
}
export function executing(p: Policy) {
  return (
    p.mode === "execute" &&
    process.env.PRIVACY_EXECUTE === "true" &&
    (process.env.PRIVACY_RECEIPT_KEY?.length ?? 0) >= 32
  );
}
export const params = (p: Policy) => [
  p.org,
  p.since,
  p.learning,
  p.assessment,
  p.holds,
];
export const scoped = `select v.*, (finished + (case when purpose='learning' then $3::int else $4::int end)*interval '24 hours') as expiry,
 (eligible and coalesce(state,'scheduled')='scheduled' and not (v.id=any($5::varchar[]))) as ready
 from privacy_runs v where org=$1 and exists(select 1 from organizations o where o.id=v.org and o.is_active) and finished >= $2::timestamptz`;
export async function preview(p: Policy) {
  const { rows } = await pool.query(
    `select purpose,count(*)::int as total,
 count(*) filter(where ready and expiry<=now())::int as due,
 count(*) filter(where not ready)::int as blocked
 from (${scoped}) q group by purpose`,
    params(p),
  );
  return rows;
}

export async function sweep(p: Policy) {
  if (!executing(p)) return 0;
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local lock_timeout='2s'");
    await client.query("set local statement_timeout='20s'");
    const lock = await client.query(
      "select pg_try_advisory_xact_lock(hashtext('privacy'),hashtext($1)) as ok",
      [p.org],
    );
    if (!lock.rows[0].ok) {
      await client.query("rollback");
      return 0;
    }
    const selected = await client.query(
      `select s.id from scenario_runs s join (${scoped}) q on q.id=s.id
 where q.ready and q.expiry<=now() order by q.expiry,s.id limit 25 for update of s skip locked`,
      params(p),
    );
    let count = 0;
    for (const { id } of selected.rows) {
      // Freeze dependent state before rechecking on a fresh READ COMMITTED snapshot.
      await client.query(
        "select id from persona_runs where scenario_run_id=$1 order by id for update",
        [id],
      );
      await client.query(
        "select f.id from feedbacks f join persona_runs p on p.id=f.persona_run_id where p.scenario_run_id=$1 for update of f",
        [id],
      );
      await client.query(
        "select id from privacy_requests where run_id=$1 for update",
        [id],
      );
      await client.query(
        "select a.id from coach_attempts a join feedbacks f on a.feedback_id=f.id join persona_runs p on p.id=f.persona_run_id where p.scenario_run_id=$1 for update of a",
        [id],
      );
      await client.query(
        "select t.id from coach_tasks t join coach_attempts a on t.attempt_id=a.id join feedbacks f on a.feedback_id=f.id join persona_runs p on p.id=f.persona_run_id where p.scenario_run_id=$1 for update of t",
        [id],
      );
      const { rows } = await client.query(
        `delete from scenario_runs s using (${scoped}) q
 where s.id=$6 and s.id=q.id and s.gateway_org_id=$1 and q.ready and q.expiry<=now()
 returning q.purpose,q.request_id`,
        [...params(p), id],
      );
      if (!rows.length) continue;
      const digest = createHmac("sha256", process.env.PRIVACY_RECEIPT_KEY!)
        .update(JSON.stringify([p.org, id]))
        .digest("hex");
      const { purpose, request_id } = rows[0];
      await client.query(
        "insert into privacy_receipts(org,purpose,run_digest,request_id,days) values($1,$2,$3,$4,$5)",
        [
          p.org,
          purpose,
          digest,
          request_id,
          purpose === "learning" ? p.learning : p.assessment,
        ],
      );
      count++;
    }
    await client.query("commit");
    return count;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}
export function startRetention() {
  const active = policies().filter(executing);
  if (!active.length) return;
  const run = async () => {
    for (const p of active) {
      try {
        const count = await sweep(p);
        console.info(JSON.stringify({ event: "retention.v1", count }));
      } catch {
        console.error("Retention sweep failed. Check database and migrations.");
      }
    }
  };
  setInterval(run, 3600000).unref();
}
