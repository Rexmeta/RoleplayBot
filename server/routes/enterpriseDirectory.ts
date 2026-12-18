import type { RequestHandler } from "express";
import { z } from "zod";
import { pool } from "../storage/db";
import {
  activeIdentity,
  identityConfig,
} from "../services/enterprise/identity";
import { hrOrg } from "../services/enterprise/policy";
const filter = z.string().trim().max(200).optional();
export const enterpriseDirectory: RequestHandler = async (req: any, res) => {
  try {
    const c = identityConfig();
    if (!c) return res.sendStatus(404);
    if (hrOrg(req.user, req.query.org) !== c.org) return res.sendStatus(403);
    res.locals.reviewOrg = c.org;
    const input = z
      .object({
        department: filter,
        title: filter,
        job: filter,
        page: z.coerce.number().int().min(1).max(1000000).default(1),
      })
      .strict()
      .safeParse(req.query);
    if (!input.success) return res.sendStatus(400);
    const { department, title, job, page } = input.data;
    const result = await pool.query(
      `with matched as (
 select i.user_id as id,u.name,i.department,i.title,i.job_function as job from enterprise_identities i
 ${activeIdentity}
 and ($3::text is null or i.department=$3)
 and ($4::text is null or i.title=$4)
 and ($5::text is null or i.job_function=$5))
 select (select count(*)::int from matched) as total,
 (select coalesce(json_agg(t),'[]') from (select * from matched order by name,id limit 25 offset $6) t) as people`,
      [
        c.org,
        c.tenant,
        department || null,
        title || null,
        job || null,
        (page - 1) * 25,
      ],
    );
    res.json(result.rows[0]);
  } catch {
    res.sendStatus(503);
  }
};
