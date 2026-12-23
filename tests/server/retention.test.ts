import { beforeEach, afterEach, vi, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import {
  policies,
  executing,
  sweep,
  managed,
} from "../../server/services/enterprise/retention";
import router from "../../server/routes/privacy";
const m = vi.hoisted(() => ({
  query: vi.fn(),
  connect: vi.fn(),
  release: vi.fn(),
}));
vi.mock("../../server/storage/db", () => ({
  pool: { query: m.query, connect: m.connect },
}));
const rule = {
  org: "org",
  mode: "execute",
  since: "2026-01-01T00:00:00Z",
  learning: 30,
  assessment: 365,
  holds: ["protected"],
};
const app = express();
app.use(
  express.json(),
  (req: any, _res, next) => {
    req.user = {
      id: "me",
      isActive: true,
      organizationId: "org",
      assignedCategoryId: req.get("limited"),
      role: req.get("actor") || "user",
    };
    next();
  },
  router,
);
beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.stubEnv("ENTERPRISE_RETENTION", JSON.stringify([rule]));
  vi.stubEnv("PRIVACY_EXECUTE", "true");
  vi.stubEnv("PRIVACY_RECEIPT_KEY", "r".repeat(32));
  m.connect.mockResolvedValue({ query: m.query, release: m.release });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
it("requires both switches and a receipt key before touching data", async () => {
  const p = policies()[0];
  expect(await sweep({ ...p, mode: "preview" })).toBe(0);
  vi.stubEnv("PRIVACY_RECEIPT_KEY", "short");
  expect(executing(p)).toBe(false);
  vi.stubEnv("PRIVACY_RECEIPT_KEY", "a".repeat(32));
  vi.stubEnv("PRIVACY_EXECUTE", "false");
  expect(await sweep(p)).toBe(0);
  expect(m.connect).not.toHaveBeenCalled();
  expect(await managed("x", "another")).toBe(false);
  expect(m.query).not.toHaveBeenCalled();
});
it("rejects ambiguous and invalid rules", () => {
  for (const rows of [
    [rule, rule],
    [{ ...rule, assessment: 0 }],
    [{ ...rule, mode: "on" }],
    [{ ...rule, since: "yesterday" }],
  ]) {
    vi.stubEnv("ENTERPRISE_RETENTION", JSON.stringify(rows));
    expect(policies).toThrow();
  }
});
function database(mode = "ok") {
  m.query.mockImplementation(async (sql: string) => {
    if (sql.includes("pg_try")) return { rows: [{ ok: mode !== "busy" }] };
    if (sql.startsWith("select s.id"))
      return { rows: [{ id: "run-sensitive" }] };
    if (sql.startsWith("delete from scenario_runs"))
      return {
        rows:
          mode === "held" ? [] : [{ purpose: "assessment", request_id: null }],
      };
    if (sql.startsWith("insert into privacy_receipts") && mode === "fail")
      throw Error("receipt failed");
    return { rows: [] };
  });
}
it("rechecks the scope under lock and stores a keyed digest before commit", async () => {
  database();
  expect(await sweep(policies()[0])).toBe(1);
  const calls = m.query.mock.calls;
  const [sql, args] = calls.find(([s]) =>
    s.startsWith("delete from scenario_runs"),
  )!;
  expect(sql).toContain("q.ready and q.expiry<=now()");
  expect(args).toEqual([
    "org",
    rule.since,
    30,
    365,
    ["protected"],
    "run-sensitive",
  ]);
  expect(calls.at(-2)?.[1]).toEqual([
    "org",
    "assessment",
    expect.stringMatching(/^[0-9a-f]{64}$/),
    null,
    365,
  ]);
  expect(calls.at(-1)?.[0]).toBe("commit");
});
it.each(["busy", "held"])("skips when %s", async (mode) => {
  database(mode);
  expect(await sweep(policies()[0])).toBe(0);
  expect(
    m.query.mock.calls.some(([q]) =>
      q.startsWith("insert into privacy_receipts"),
    ),
  ).toBe(false);
  expect(m.release).toHaveBeenCalledOnce();
});
it("rolls back deletion when receipt insertion fails", async () => {
  database("fail");
  await expect(sweep(policies()[0])).rejects.toThrow("receipt failed");
  expect(m.query.mock.calls.at(-1)?.[0]).toBe("rollback");
  expect(m.release).toHaveBeenCalledOnce();
});
it("does not allow role or org overrides or cross-origin form submissions", async () => {
  await request(app).get("/admin").expect(403);
  await request(app)
    .get("/admin")
    .set("actor", "admin")
    .set("limited", "a")
    .expect(403);
  await request(app).get("/mine?org=other").expect(403);
  await request(app).post("/mine/x/request").expect(403);
  expect(m.query).not.toHaveBeenCalled();
});
it("exports only the signed-in owner's allowlisted fields", async () => {
  m.query.mockResolvedValue({ rows: [] });
  await request(app).get("/mine/missing/export").expect(404);
  const [sql, args] = m.query.mock.calls[0];
  expect(sql).toContain("q.owner=$6 and q.id=$7");
  expect(sql).not.toMatch(
    /scenario_snapshot|detailed_feedback|password|provider_text/,
  );
  expect(args.slice(-2)).toEqual(["me", "missing"]);
});
it("refuses stale reviews and any request to erase immediately", async () => {
  m.query.mockResolvedValue({ rowCount: 0 });
  const send = (state: string) =>
    request(app)
      .post("/admin/ea729334-85e7-4afe-82b6-d42154191c7b")
      .set("actor", "admin")
      .set("X-Privacy-Action", "1")
      .send({ state, from: "pending" });
  await send("erase").expect(400);
  await send("scheduled").expect(409);
  expect(m.query).toHaveBeenCalledOnce();
  expect(m.query.mock.calls[0][0]).toContain("r.state=$9");
});
