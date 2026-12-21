import express from "express";
import request from "supertest";
import { beforeEach, afterEach, it, vi, expect } from "vitest";
import createHr from "../../server/routes/hrAnalytics";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getOrganization: vi.fn(),
  scopedReports: vi.fn(),
  impactSource: vi.fn(),
}));
vi.mock("../../server/storage", () => ({ storage: mocks }));
vi.mock("../../server/storage/db", () => ({ db: {} }));
vi.mock("@shared/schema", () => ({ hrBenchmarkTargets: {}, users: {} }));
vi.mock("../../server/services/enterprise/review", () => ({
  scopedReports: mocks.scopedReports,
  impactSource: mocks.impactSource,
}));
vi.mock("../../server/routes/routerHelpers", () => ({
  asyncHandler: (fn: any) => (req: any, res: any, next: any) =>
    fn(req, res, next).catch(next),
  createHttpError: (status: number) => Object.assign(Error(), { status }),
}));
const actor = {
  id: "r",
  role: "admin",
  organizationId: "A",
  assignedOrganizationId: null,
  isActive: true,
  isAnonymized: false,
};
const app = express();
app.use(
  express.json(),
  createHr((req: any, _res: any, next: any) => {
    req.user = actor;
    next();
  }),
);
app.use((err: any, _req: any, res: any, _next: any) =>
  res.sendStatus(err.status || 500),
);
beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  mocks.getUser.mockResolvedValue(actor);
  mocks.getOrganization.mockResolvedValue({ isActive: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
it("rejects cross-org read, write and export even for administrators", async () => {
  await request(app)
    .get("/api/analytics/hr/team-competency?orgId=B")
    .expect(403);
  await request(app)
    .get("/api/analytics/hr/export/team-competency?orgId=B")
    .expect(403);
  await request(app)
    .put("/api/analytics/hr/benchmark-targets")
    .send({ orgId: "B", targets: [] })
    .expect(403);
  expect(mocks.scopedReports).not.toHaveBeenCalled();
});
it("rechecks actor and tenant status against storage", async () => {
  mocks.getUser.mockResolvedValueOnce({ ...actor, isActive: false });
  await request(app).get("/api/analytics/hr/team-competency").expect(403);
  mocks.getOrganization.mockResolvedValueOnce({ isActive: false });
  await request(app).get("/api/analytics/hr/team-competency").expect(403);
});
it("returns no staff list when no assessments are assigned", async () => {
  mocks.scopedReports.mockResolvedValue(new Map());
  const r = await request(app)
    .get("/api/analytics/hr/team-competency")
    .expect(200);
  expect(r.body.members).toEqual([]);
  await request(app)
    .get("/api/analytics/hr/member-feedbacks?userId=other")
    .expect(403);
  expect(mocks.scopedReports).toHaveBeenCalledWith("A", "r", "other");
});
it("projects approved reports without including the raw conversation", async () => {
  mocks.scopedReports.mockResolvedValue(
    new Map([
      [
        "learner",
        [
          {
            createdAt: new Date(),
            overallScore: 80,
            personaRunId: "p",
            scores: [],
            detailedFeedback: { strengths: ["one"] },
            conversationSnapshot: ["private"],
          },
        ],
      ],
    ]),
  );
  const r = await request(app)
    .get("/api/analytics/hr/member-feedbacks?userId=learner")
    .expect(200);
  expect(r.body.sessions[0].overallScore).toBe(80);
  expect(r.text).not.toContain("private");
});

it("limits impact to the active reviewer and one program filter", async () => {
  const url = "/api/analytics/hr/impact";
  try {
    vi.stubEnv("HRD_IMPACT_ENABLED", "false");
    await request(app).get(url).expect(404);
    vi.stubEnv("HRD_IMPACT_ENABLED", "true");
    await request(app).get(url + "?orgId=B").expect(403);
    await request(app).get(url + "?learner=a").expect(400);
    await request(app).get(url + "?program=a&program=b").expect(400);
    mocks.getUser.mockResolvedValueOnce({ ...actor, isActive: false });
    await request(app).get(url).expect(403);
    expect(mocks.impactSource).not.toHaveBeenCalled();
    mocks.impactSource.mockResolvedValue({ choices: [], report: null });
    await request(app).get(url + "?program=P").expect(200)
      .expect("Cache-Control", "private, no-store");
    expect(mocks.impactSource).toHaveBeenCalledWith("A", "r", "P");
  } finally {
    vi.unstubAllEnvs();
  }
});
