import { Router, json, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../storage/db";
import {
  identityConfig,
  sessionName,
  authorization,
  exchange,
  issueSession,
  random,
  equal,
  type IdentityConfig,
} from "../services/enterprise/identity";
import { accessAudit } from "../middleware/accessAudit";

const router = Router();
const flow = "__Host-roleplay-oidc";
const cookie = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
};
const core = "urn:ietf:params:scim:schemas:core:2.0:User";
const ext = "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User";
const scimError = (res: Response, status: number, detail: string) =>
  res
    .status(status)
    .json({
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      status: String(status),
      detail,
    });
router.use(accessAudit("identity"));
router.use("/scim", json({ type: "application/scim+json", limit: "64kb" }));
router.get("/status", (_req, res) => res.json({ enabled: !!identityConfig() }));
router.get("/start", (_req, res) => {
  const config = identityConfig();
  if (!config) return res.sendStatus(404);
  const verifier = random();
  res.cookie(flow, verifier, { ...cookie, maxAge: 600000 });
  res.redirect(authorization(config, verifier));
});
router.get("/callback", async (req, res) => {
  res.set("Referrer-Policy", "no-referrer");
  res.clearCookie(flow, cookie);
  try {
    const config = identityConfig();
    if (!config) return res.sendStatus(404);
    const { state, code } = z
      .object({ state: z.string(), code: z.string() })
      .parse(req.query);
    const oid = await exchange(config, req.cookies?.[flow] ?? "", state, code);
    res.locals.reviewOrg = config.org;
    res.locals.identitySubject = oid;
    const token = await issueSession(config, oid);
    res.clearCookie("token");
    res.cookie(sessionName, token, { ...cookie, maxAge: 8 * 3600000 });
    res.redirect(303, "/");
  } catch {
    res
      .status(403)
      .send(
        "기업 로그인을 완료할 수 없습니다. 계정 배정을 확인한 후 다시 로그인하세요.",
      );
  }
});

const field = z.string().trim().min(1).max(200);
const record = z.object({
  userName: z.string().trim().email().max(254).toLowerCase(),
  displayName: field,
  externalId: z.string().uuid().toLowerCase(),
  active: z.boolean(),
  title: field.nullable().optional(),
  userType: field.nullable().optional(),
  [ext]: z.object({ department: field.nullable().optional() }).optional(),
});
type Person = z.infer<typeof record>;
type Row = {
  id: string;
  email: string;
  name: string;
  object_id: string;
  enabled: boolean;
  title: string | null;
  department: string | null;
  job_function: string | null;
};
function resource(row: Row) {
  return {
    schemas: [core, ext],
    id: row.id,
    userName: row.email,
    displayName: row.name,
    externalId: row.object_id,
    active: row.enabled,
    title: row.title ?? undefined,
    userType: row.job_function ?? undefined,
    [ext]: { department: row.department ?? undefined },
    meta: { resourceType: "User" },
  };
}
export function patchUser(current: Person, body: unknown) {
  const { Operations } = z
    .object({
      Operations: z
        .array(
          z.object({
            op: z.string(),
            path: z.string().optional(),
            value: z.unknown(),
          }),
        )
        .min(1)
        .max(30),
    })
    .parse(body);
  const next = { ...current };
  function set(path: string, value: unknown) {
    switch (path.toLowerCase()) {
      case "active":
        next.active = z
          .union([
            z.boolean(),
            z
              .enum(["True", "False", "true", "false"])
              .transform((x) => x.toLowerCase() === "true"),
          ])
          .parse(value);
        break;
      case "username":
        next.userName = z.string().parse(value);
        break;
      case "displayname":
        next.displayName = field.parse(value);
        break;
      case "title":
        next.title = field.nullable().parse(value);
        break;
      case "usertype":
        next.userType = field.nullable().parse(value);
        break;
      case ext.toLowerCase() + ":department":
        next[ext] = { department: field.nullable().parse(value) };
        break;
      default:
        throw Error("invalid_patch");
    }
  }
  for (const op of Operations) {
    if (!["replace", "add", "remove"].includes(op.op.toLowerCase()))
      throw Error("invalid_patch");
    if (op.path)
      set(op.path, op.op.toLowerCase() === "remove" ? null : op.value);
    else {
      if (
        op.op.toLowerCase() === "remove" ||
        !op.value ||
        typeof op.value !== "object" ||
        Array.isArray(op.value)
      )
        throw Error("invalid_patch");
      for (const [path, value] of Object.entries(op.value)) set(path, value);
    }
  }
  return record.parse(next);
}

const base = `select u.id,u.name,u.email,i.object_id,i.enabled,i.title,i.department,i.job_function
 from enterprise_identities i join users u on u.id=i.user_id and u.organization_id=i.org_id
 where i.org_id=$1 and i.tenant_id=$2 and u.role='user' and not u.is_anonymized`;
async function read(req: Request, res: Response, c: IdentityConfig) {
  const params = [c.org, c.tenant];
  if (req.params.id) {
    const r = await pool.query(base + " and u.id=$3", [
      ...params,
      req.params.id,
    ]);
    return r.rows.length
      ? res.json(resource(r.rows[0]))
      : scimError(res, 404, "User not found");
  }
  let where = "";
  if (req.query.filter !== undefined) {
    const match = z
      .string()
      .max(350)
      .parse(req.query.filter)
      .match(/^(userName|externalId|id)\s+eq\s+"([^"]+)"$/i);
    if (!match) return scimError(res, 400, "Unsupported filter");
    const key = match[1].toLowerCase();
    where =
      key === "username"
        ? " and lower(u.email)=lower($3)"
        : key === "id"
          ? " and u.id=$3"
          : " and i.object_id::text=lower($3)";
    params.push(match[2]);
  }
  const start = z.coerce
    .number()
    .int()
    .min(1)
    .max(2147483647)
    .parse(req.query.startIndex ?? 1);
  const count = Math.min(
    100,
    z.coerce
      .number()
      .int()
      .nonnegative()
      .parse(req.query.count ?? 100),
  );
  const result = await pool.query(
    `with matches as (${base + where}) select (select count(*)::int from matches) as total,
 (select coalesce(json_agg(page),'[]') from (select * from matches order by id limit $${params.length + 1} offset $${params.length + 2}) page) as page`,
    [...params, count, start - 1],
  );
  const { total, page } = result.rows[0];
  return res.json({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: total,
    startIndex: start,
    itemsPerPage: page.length,
    Resources: page.map(resource),
  });
}

async function write(req: Request, res: Response, c: IdentityConfig) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const create = req.method === "POST";
    let person: Person;
    let id = req.params.id;
    if (create) {
      person = record.parse(req.body);
      const user = await client.query(
        `insert into users(email,password,name,organization_id,company_id,is_active,role)
 select $1,$2,$3,o.id,o.company_id,$4,'user' from organizations o join companies c on c.id=o.company_id
 where o.id=$5 and o.is_active and c.is_active returning id`,
        [
          person.userName,
          "!sso-" + random(),
          person.displayName,
          person.active,
          c.org,
        ],
      );
      if (!user.rows.length) throw Error("not_found");
      id = user.rows[0].id;
      await client.query(
        `insert into enterprise_identities(user_id,org_id,tenant_id,object_id,enabled) values($1,$2,$3,$4,$5)`,
        [id, c.org, c.tenant, person.externalId, person.active],
      );
    } else {
      const current = await client.query(
        base + " and u.id=$3 for update of i,u",
        [c.org, c.tenant, id],
      );
      if (!current.rows.length) throw Error("not_found");
      const before = resource(current.rows[0]);
      person =
        req.method === "DELETE"
          ? { ...before, active: false }
          : req.method === "PATCH"
            ? patchUser(before, req.body)
            : record.parse(req.body);
      if (person.externalId !== before.externalId) throw Error("invalid_patch");
      await client.query(
        "update users set email=$2,name=$3,is_active=$4,updated_at=now() where id=$1",
        [id, person.userName, person.displayName, person.active],
      );
    }
    await client.query(
      `update enterprise_identities set enabled=$2,title=$3,department=$4,job_function=$5,revision=gen_random_uuid() where user_id=$1`,
      [
        id,
        person.active,
        person.title ?? null,
        person[ext]?.department ?? null,
        person.userType ?? null,
      ],
    );
    await client.query("delete from enterprise_sessions where user_id=$1", [
      id,
    ]);
    const saved = await client.query(base + " and u.id=$3", [
      c.org,
      c.tenant,
      id,
    ]);
    if (!saved.rows.length) throw Error("not_found");
    await client.query("commit");
    res.locals.identitySubject = person.externalId;
    res.locals.identityEnabled = person.active;
    if (req.method === "DELETE") return res.status(204).end();
    return res
      .status(create ? 201 : 200)
      .location(c.origin + "/api/enterprise/scim/v2/Users/" + id)
      .json(resource(saved.rows[0]));
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

async function scim(req: Request, res: Response) {
  res.type("application/scim+json");
  try {
    const c = identityConfig();
    if (!c) return res.sendStatus(404);
    if (!equal(req.get("authorization") ?? "", "Bearer " + c.scimToken))
      return scimError(res, 401, "Unauthorized");
    res.locals.reviewOrg = c.org;
    if (req.method === "GET" || req.method === "HEAD")
      return await read(req, res, c);
    return await write(req, res, c);
  } catch (err: any) {
    if (err.code === "23505")
      return scimError(res, 409, "Identity already exists");
    if (err.message === "not_found")
      return scimError(res, 404, "User not found");
    if (err instanceof z.ZodError || err.message === "invalid_patch")
      return scimError(res, 400, "Invalid user or unsupported operation");
    return scimError(res, 503, "Provisioning unavailable");
  }
}
router.route("/scim/v2/Users").get(scim).post(scim);
router.route("/scim/v2/Users/:id").get(scim).put(scim).patch(scim).delete(scim);
export default router;
