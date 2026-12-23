import express from "express";
import request from "supertest";
import { afterEach, expect, it, vi, beforeEach } from "vitest";
import router from "../../server/routes/competency";
const m = vi.hoisted(() => ({
  actor: vi.fn(),
  enabled: vi.fn(),
  choices: vi.fn(),
  write: vi.fn(),
  queue: [] as unknown[][],
}));
vi.mock("@shared/schema", () => ({ competencyVersions: {} }));
vi.mock("../../server/services/enterprise/competency", () => ({
  choices: m.choices,
  studioEnabled: m.enabled,
}));
vi.mock("../../server/storage", () => {
  const db = {
    transaction: (fn: any) => fn(db),
    execute: vi.fn(),
    select: () => {
      const chain: any = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: () => m.queue.shift(),
        then: (resolve: any) => resolve(m.queue.shift()),
      };
      return chain;
    },
    insert: () => ({ values: m.write }),
    update: () => ({ set: (v: any) => ({ where: () => m.write(v) }) }),
  };
  return {
    db,
    storage: {
      getUser: m.actor,
      getOrganization: async () => ({ isActive: true }),
    },
  };
});
vi.mock("../../server/routes/routerHelpers", () => ({
  asyncHandler: (fn: any) => (req: any, res: any, next: any) =>
    fn(req, res, next).catch(next),
  createHttpError: (status: number) => Object.assign(Error(), { status }),
}));
const app = express();
app.use(
  express.json(),
  (req: any, _res, next) => {
    req.user = { id: "a", role: req.headers["test-role"] ?? "admin" };
    next();
  },
  router,
);
app.use((err: any, _req: any, res: any, _next: any) =>
  res.sendStatus(err.status || 500),
);
const actor = { id: "a", role: "admin", isActive: true, organizationId: "o" };
const row = {
  scenario: "s",
  job: "영업",
  grade: "팀장",
  competency: "리더십",
  name: "질문",
  goal: "질문하기",
  example: "왜요?",
  key: "q",
  target: 80,
  weight: 20,
  practice: "없음",
};
const data = { rows: [row], title: "리더십", base: 0 };
beforeEach(() => {
  m.enabled.mockReturnValue(true);
  m.actor.mockResolvedValue(actor);
  m.choices.mockResolvedValue([{ scenario: "s", key: "q" }]);
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  m.queue.length = 0;
});
it("denies disabled studios and non-staff", async () => {
  m.enabled.mockReturnValueOnce(false);
  await request(app).get("/").expect(404);
  m.actor.mockResolvedValue({ ...actor, role: "user" });
  await request(app).get("/").set("test-role", "user").expect(403);
});
it("rejects injected org and missing or invalid dimensions", async () => {
  await request(app)
    .post("/drafts")
    .send({ ...data, org: "other" })
    .expect(400);
  await request(app)
    .post("/drafts")
    .send({ ...data, rows: [{ ...row, key: "missing" }] })
    .expect(400);
  expect(m.write).not.toHaveBeenCalled();
});
it("binds a new version to the authenticated organization", async () => {
  m.queue.push([{ version: 4 }], []);
  await request(app).post("/drafts").send(data).expect(201);
  expect(m.write.mock.calls[0][0]).toMatchObject({
    org: "o",
    author: "a",
    version: 5,
  });
});
it("refuses operator approvals, missing drafts, stale drafts and self approval", async () => {
  m.actor.mockResolvedValueOnce({ ...actor, role: "operator" });
  await request(app)
    .post("/d/publish")
    .set("test-role", "operator")
    .expect(403);
  m.queue.push(
    [],
    [{ ...data, author: "b" }],
    [{ version: 1 }],
    [{ ...data, author: "a" }],
    [],
  );
  for (const status of [404, 409, 409])
    await request(app).post("/d/publish").expect(status);
  expect(m.write).not.toHaveBeenCalled();
});
it("publishes a validated draft from a different author", async () => {
  m.queue.push([{ ...data, id: "d", author: "operator" }], []);
  await request(app).post("/d/publish").expect(200);
  expect(m.write.mock.calls[0][0]).toMatchObject({ approvedBy: "a" });
});
