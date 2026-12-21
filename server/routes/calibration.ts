import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { accessAudit } from "../middleware/accessAudit";
import { storage } from "../storage";
import { pool } from "../storage/db";
import { calibrationSources } from "../services/enterprise/review";
import { staffOrg } from "../services/enterprise/policy";
import { gatewayFeedback } from "../services/enterprise/roleplayGateway";
import { protectedRoleplay } from "../services/enterprise/roleplayMode";
import { redact } from "../services/enterprise/coachGateway";
import {
  snapshot,
  metrics,
  validateRatings,
  evidence,
  type Case,
  type Panel,
  type Rating,
} from "../services/enterprise/calibration";

const router = Router();
router.use(accessAudit("calibration"));
const deny = (status: number) =>
  Object.assign(Error("Calibration unavailable"), { status });
type Scope = {
  id: string;
  org: string;
  category: string | null;
  admin: boolean;
};
async function scope(req: any): Promise<Scope> {
  if (process.env.ASSESSMENT_CALIBRATION !== "true") throw deny(404);
  if (req.playBinding || !req.user?.id || Object.keys(req.query).length)
    throw deny(403);
  const actor = await storage.getUser(req.user.id);
  const org = staffOrg(actor);
  if (!actor || !org || actor.role !== req.user.role) throw deny(403);
  return {
    id: actor.id,
    org,
    category: actor.assignedCategoryId,
    admin: actor.role === "admin",
  };
}
function handle(
  fn: (req: any, res: any, actor: Scope) => Promise<unknown>,
): RequestHandler {
  return async (req, res) => {
    try {
      const actor = await scope(req);
      res.locals.reviewOrg = actor.org;
      if (req.method === "POST" && req.get("x-calibration") !== "1")
        throw deny(403);
      await fn(req, res, actor);
    } catch (e: any) {
      res.sendStatus(
        [400, 403, 404, 409, 429, 502].includes(e?.status) ? e.status : 503,
      );
    }
  };
}
async function find(a: Scope, id: string) {
  const [row] = await calibrationSources(a.org, a.id, a.category, id);
  const c = snapshot(row);
  if (!c) throw deny(404);
  return c;
}
async function panels(a: Scope, cases: Case[]) {
  if (!cases.length) return [];
  const ids = cases.map((c) => c.id);
  const { rows } = await pool.query(
    `select feedback_id,revision,reviewer=$2 as mine,ratings,'human' as kind from assessment_ratings where feedback_id=any($1::varchar[])
 union all select feedback_id,revision,false,ratings,state from assessment_repeats where feedback_id=any($1::varchar[])`,
    [ids, a.id],
  );
  return cases.map((c) => {
    const p: Panel & { mine: Rating[] | null; slots: number } = {
      c,
      humans: [],
      repeats: [],
      mine: null,
      slots: 0,
    };
    for (const row of rows) {
      if (row.feedback_id !== c.id || row.revision !== c.revision) continue;
      if (row.kind !== "human") p.slots++;
      const values = validateRatings(c, row.ratings);
      if (!values) continue;
      if (row.kind === "human") {
        p.humans.push(values);
        if (row.mine) p.mine = values;
      } else if (row.kind === "done") p.repeats.push(values);
    }
    return p;
  });
}
router.get(
  "/",
  handle(async (_req, res, a) => {
    const rows = await calibrationSources(a.org, a.id, a.category);
    const cases = rows.map(snapshot).filter((x): x is Case => !!x);
    const data = await panels(a, cases);
    res.json({
      excluded: rows.length - cases.length,
      items: data.map(({ c, mine }) => ({
        id: c.id,
        title: c.title,
        submitted: !!mine,
      })),
      metrics: metrics(data.filter((p) => p.mine)),
    });
  }),
);
const canRepeat = (a: Scope, c: Case) =>
  a.admin &&
  process.env.CALIBRATION_REPEAT === "true" &&
  protectedRoleplay() &&
  c.model.provider === "enterprise-gateway" &&
  !!c.model.inputHash &&
  !!c.model.language;
router.get(
  "/:id",
  handle(async (req, res, a) => {
    const c = await find(a, req.params.id);
    const [p] = await panels(a, [c]);
    res.json({
      id: c.id,
      revision: c.revision,
      title: c.title,
      dims: c.dims,
      turns: c.turns.map((t) => ({
        sender: t.sender,
        message: redact(t.message).value,
      })),
      comparison: p.mine
        ? {
            mine: p.mine,
            ai: c.grades,
            model: c.model.model,
            aiEvidence: c.dims.map((d) => evidence(c, d.key)),
            humanCount: p.humans.length,
            humanMeans: c.dims.map(
              (_, i) =>
                p.humans.reduce((n, r) => n + r[i].score, 0) / p.humans.length,
            ),
            repeatScores: p.repeats.map((r) => r.map((x) => x.score)),
            remaining: canRepeat(a, c) ? 2 - p.slots : 0,
          }
        : null,
    });
  }),
);
const revision = z.string().regex(/^[a-f0-9]{64}$/);
router.post(
  "/:id/rate",
  handle(async (req, res, a) => {
    const body = z
      .object({ revision, ratings: z.array(z.unknown()).max(60) })
      .strict()
      .safeParse(req.body);
    if (!body.success) throw deny(400);
    const c = await find(a, req.params.id);
    if (c.revision !== body.data.revision) throw deny(409);
    const values = validateRatings(c, body.data.ratings);
    if (!values) throw deny(400);
    const result = await pool.query(
      "insert into assessment_ratings(feedback_id,reviewer,revision,ratings) values($1,$2,$3,$4::jsonb) on conflict do nothing",
      [c.id, a.id, c.revision, JSON.stringify(values)],
    );
    res.sendStatus(result.rowCount ? 201 : 409);
  }),
);
router.post(
  "/:id/repeat",
  handle(async (req, res, a) => {
    const body = z
      .object({ revision, slot: z.number().int().min(1).max(2) })
      .strict()
      .safeParse(req.body);
    if (!body.success) throw deny(400);
    const c = await find(a, req.params.id);
    if (!canRepeat(a, c)) throw deny(403);
    if (c.revision !== body.data.revision) throw deny(409);
    const [p] = await panels(a, [c]);
    if (!p.mine || body.data.slot !== p.slots + 1) throw deny(409);
    const args = [c.id, c.revision, body.data.slot];
    const reserved = await pool.query(
      `insert into assessment_repeats(feedback_id,revision,slot,actor)
 select $1,$2,$3,$4 where not exists (select 1 from assessment_repeats where feedback_id=$1 and revision=$2 and state='pending' and started_at>now()-interval '3 minutes') on conflict do nothing`,
      [...args, a.id],
    );
    if (!reserved.rowCount) throw deny(409);
    try {
      const prompts = z
        .object({
          dimensions: z.array(
            z.object({
              key: z.string(),
              description: z.string().nullish(),
              evaluationPrompt: z.string().nullish(),
            }),
          ),
        })
        .parse(c.prompt);
      const dims = c.dims.map((d) => {
        const x = prompts.dimensions.find((q) => q.key === d.key);
        return {
          ...d,
          description: x?.description ?? undefined,
          evaluationPrompt: x?.evaluationPrompt ?? undefined,
        };
      });
      const result = await gatewayFeedback(
        c.run,
        c.turns,
        dims,
        c.model.language!,
        { org: a.org, hash: c.model.inputHash! },
      );
      const current = await scope(req);
      if (
        current.org !== a.org ||
        !current.admin ||
        (await find(current, c.id)).revision !== c.revision
      )
        throw deny(409);
      const values = validateRatings(
        c,
        result.data.scores.map((s) => ({
          key: s.category,
          score: s.score,
          turn: s.evidence[0].turnIndex,
        })),
      );
      if (!values || result.model !== c.model.model) throw deny(502);
      const saved = await pool.query(
        "update assessment_repeats set state='done',ratings=$4::jsonb where feedback_id=$1 and revision=$2 and slot=$3 and state='pending'",
        [...args, JSON.stringify(values)],
      );
      if (!saved.rowCount) throw deny(409);
      res.sendStatus(201);
    } catch (e) {
      await pool.query(
        "update assessment_repeats set state='failed' where feedback_id=$1 and revision=$2 and slot=$3 and state='pending'",
        args,
      );
      throw e;
    }
  }),
);
export default router;
