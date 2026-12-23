import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { pool } from "../storage/db";
import { hrOrg } from "../services/enterprise/policy";
import {
  policies,
  params,
  scoped,
  preview,
  executing,
  type Policy,
} from "../services/enterprise/retention";
import { accessAudit } from "../middleware/accessAudit";

const router = Router();
router.use(accessAudit("privacy"));
function endpoint(
  admin: boolean,
  handle: (req: any, res: any, p: Policy) => Promise<unknown>,
): RequestHandler {
  return async (req: any, res) => {
    try {
      const actor = req.user;
      if (
        !actor?.id ||
        !actor.isActive ||
        actor.isAnonymized ||
        req.playBinding ||
        req.query.org !== undefined
      )
        return res.sendStatus(403);
      const org = admin ? hrOrg(actor, undefined) : actor.organizationId;
      if (!org || (admin ? actor.role !== "admin" : actor.role !== "user"))
        return res.sendStatus(403);
      const p = policies().find((x) => x.org === org);
      if (!p) return res.sendStatus(404);
      res.locals.reviewOrg = org;
      if (req.method === "POST" && req.get("x-privacy-action") !== "1")
        return res.sendStatus(403);
      await handle(req, res, p);
    } catch {
      res
        .status(503)
        .json({ message: "개인정보 처리 작업을 완료하지 못했습니다." });
    }
  };
}
router.get(
  "/mine",
  endpoint(false, async (req, res, p) => {
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(1000000)
      .safeParse(req.query.page ?? 1);
    if (!page.success) return res.sendStatus(400);
    const { rows } = await pool.query(
      `select id,scenario_name,purpose,finished,expiry,state,request_id from (${scoped}) q
 where owner=$6 order by finished desc,id limit 21 offset $7`,
      [...params(p), req.user.id, (page.data - 1) * 20],
    );
    res.json({
      active: executing(p),
      items: rows.slice(0, 20),
      more: rows.length > 20,
    });
  }),
);
router.get(
  "/mine/:id/export",
  endpoint(false, async (req, res, p) => {
    const { rows } = await pool.query(
      `select q.scenario_name,q.purpose,q.finished,q.expiry,
 (select coalesce(json_agg(t order by t.created_at,t.id),'[]') from (
 select m.id,m.message,m.created_at from persona_runs pr join chat_messages m on m.persona_run_id=pr.id
 where pr.scenario_run_id=q.id and m.sender='user' and pr.transcript_protocol<>'ledger-v1'
 union all
 select l.id,l.canonical_text as message,l.created_at from persona_runs pr join conversation_ledger_utterances l on l.persona_run_id=pr.id
 where pr.scenario_run_id=q.id and pr.transcript_protocol='ledger-v1' and l.speaker='user' and l.canonical_text is not null
 ) t) as my_turns,
 (select coalesce(json_agg(json_build_object('answer',a.answer,'submitted',a.created_at)),'[]') from persona_runs pr
 join feedbacks f on f.persona_run_id=pr.id join coach_attempts a on a.feedback_id=f.id
 where pr.scenario_run_id=q.id and a.owner=$6 and a.org=$1) as practice
 from (${scoped}) q where q.owner=$6 and q.id=$7`,
      [...params(p), req.user.id, req.params.id],
    );
    if (!rows.length) return res.sendStatus(404);
    res.attachment("my-roleplay.json").json(rows[0]);
  }),
);
router.post(
  "/mine/:id/request",
  endpoint(false, async (req, res, p) => {
    const result = await pool.query(
      `insert into privacy_requests(org,owner,run_id)
 select q.org,q.owner,q.id from (${scoped}) q join scenario_runs s on s.id=q.id
 where q.id=$6 and q.owner=$7 for update of s
 on conflict(run_id) do nothing returning id`,
      [...params(p), req.params.id, req.user.id],
    );
    res.sendStatus(result.rowCount ? 201 : 409);
  }),
);
router.get(
  "/admin",
  endpoint(true, async (_req, res, p) => {
    const counts = await preview(p);
    const queue = await pool.query(
      `select request_id,purpose,state,expiry from (${scoped}) q
 where state in ('pending','held') order by state desc,expiry limit 100`,
      params(p),
    );
    const receipts = await pool.query(
      "select id,purpose,request_id,days,erased_at from privacy_receipts where org=$1 order by erased_at desc limit 30",
      [p.org],
    );
    res.json({
      active: executing(p),
      learning: p.learning,
      assessment: p.assessment,
      since: p.since,
      counts,
      queue: queue.rows,
      receipts: receipts.rows,
    });
  }),
);
router.post(
  "/admin/:id",
  endpoint(true, async (req, res, p) => {
    const input = z
      .object({
        from: z.enum(["pending", "held"]),
        state: z.enum(["scheduled", "held"]),
      })
      .strict()
      .safeParse(req.body);
    if (
      !input.success ||
      input.data.from === input.data.state ||
      !z.string().uuid().safeParse(req.params.id).success
    )
      return res.sendStatus(400);
    const result = await pool.query(
      `update privacy_requests r set state=$7,reviewed_at=now()
 from (${scoped}) q where r.id=$6 and r.org=$1 and r.run_id=q.id and r.owner<>$8 and r.state=$9 returning r.id`,
      [
        ...params(p),
        req.params.id,
        input.data.state,
        req.user.id,
        input.data.from,
      ],
    );
    if (result.rowCount) res.locals.privacyDecision = input.data.state;
    res.sendStatus(result.rowCount ? 200 : 409);
  }),
);
export default router;
