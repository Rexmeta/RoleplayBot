import { describe, it, expect, vi, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import {
  assessmentOrg,
  staffOrg,
  hrOrg,
  privateScenarios,
} from "../../server/services/enterprise/policy";
import { accessAudit, fingerprint } from "../../server/middleware/accessAudit";
import { checkTokenQuota } from "../../server/middleware/tokenQuotaMiddleware";
import {
  reviewerRows,
  mayReview,
  scopedReports,
} from "../../server/services/enterprise/review";
const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getOrCreateSubscription: vi.fn(),
  query: vi.fn(),
}));
vi.mock("../../server/storage", () => ({ storage: mocks }));
vi.mock("@shared/schema", async () => ({
  ...(await import("../../shared/schema/users")),
  ...(await import("../../shared/schema/scenarios")),
  ...(await import("../../shared/schema/conversations")),
  ...(await import("../../shared/schema/feedback")),
  ...(await import("../../shared/schema/review")),
  UNLIMITED_QUOTA: -1,
}));
vi.mock("../../server/storage/db", async () => {
  const { drizzle } = await import("drizzle-orm/node-postgres");
  return { db: drizzle({ client: { query: mocks.query } as any }) };
});
const staff = {
  id: "a",
  role: "operator",
  organizationId: "A",
  assignedOrganizationId: null,
  assignedCategoryId: null,
  isActive: true,
  isAnonymized: false,
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});
describe("enterprise boundary", () => {
  it("requires assigned organization and restricts category-only staff", () => {
    expect(hrOrg(staff, "A")).toBe("A");
    expect(hrOrg({ ...staff, assignedOrganizationId: "B" }, "A")).toBeNull();
    expect(
      hrOrg({ ...staff, assignedCategoryId: "team" }, undefined),
    ).toBeNull();
    expect(hrOrg({ ...staff, role: "admin" }, "B")).toBeNull();
    expect(hrOrg(staff, ["A"])).toBeNull();
  });
  it("rejects inactive, anonymized and unscoped reviewers", () => {
    for (const patch of [
      { isActive: false },
      { isAnonymized: true },
      { organizationId: null },
      { role: "user" },
    ])
      expect(staffOrg({ ...staff, ...patch })).toBeNull();
  });
  it("malformed mappings fail closed", () => {
    for (const value of ["{", "null", "[{}]"])
      expect(privateScenarios("A", value)).toBeNull();
    expect(
      privateScenarios(
        "A",
        '[{"org":"A","scenario":"secret"},{"org":"B","scenario":"other"}]',
      ),
    ).toEqual(["secret"]);
  });
  it("never grants access on role alone", async () => {
    mocks.getUser.mockResolvedValue(staff);
    mocks.query.mockResolvedValue({ rows: [] });
    expect(await mayReview("a", "run", "learner")).toBe(false);
    expect(await mayReview("a", "run", "")).toBe(false);
    expect(mocks.query).toHaveBeenCalledTimes(1);
  });
  it("binds the reviewer, membership, grant period and coaching exclusion in both SQL paths", async () => {
    vi.stubEnv("SKILLS_COACH_MAPPINGS", '[{"org":"A","scenario":"private"}]');
    mocks.getUser.mockResolvedValue(staff);
    mocks.query.mockResolvedValue({ rows: [] });
    await mayReview("a", "run", "learner");
    await scopedReports("A", "a", "learner");
    await reviewerRows("a", "learner");
    expect(mocks.query).toHaveBeenCalledTimes(3);
    for (const [query, params] of mocks.query.mock.calls) {
      for (const column of [
        '"scenario_runs"."review_org_id" =',
        '"assessment_reviewers"."revoked_at" is null',
        '"assessment_reviewers"."expires_at" > now()',
        '"users"."organization_id" =',
        '"scenarios"."organization_id" =',
        '"scenario_runs"."scenario_id" not in',
        '"scenario_runs"."started_at" AT TIME ZONE',
      ])
        expect(query.text).toContain(column);
      expect(params).toEqual(
        expect.arrayContaining(["A", "a", "learner", "private", "completed"]),
      );
    }
  });
  it("logs a denied read once without the request or its identifiers", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const app = express();
    app.use(accessAudit("coach"));
    app.get("/runs/:id", (req: any, res) => {
      req.user = { id: "raw-user" };
      res.status(403).json({ answer: "secret-answer" });
    });
    await request(app)
      .get("/runs/raw-id?q=secret-query")
      .expect(403)
      .expect("Cache-Control", "private, no-store");
    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0][0];
    expect(line).not.toMatch(/raw-user|raw-id|secret-answer|secret-query/);
    expect(JSON.parse(line)).toMatchObject({
      actor: fingerprint("raw-user"),
      resource: fingerprint("raw-id"),
      status: 403,
      route: "/runs/:id",
    });
  });
  it.each([
    [0, 0, 402],
    [10, 9, 200],
    [10, 10, 402],
    [-1, 1000, 200],
    [undefined, 0, 503],
    [10, -1, 503],
  ])("enforces budget %s used %s", async (limit, used, status) => {
    mocks.getOrCreateSubscription.mockResolvedValue({
      plan: { tokenQuotaMonthly: limit },
      subscription: { tokensUsedThisCycle: used },
    });
    const app = express();
    app.get(
      "/",
      (req: any, _res, next) => {
        req.user = staff;
        next();
      },
      checkTokenQuota,
      (_req, res) => res.sendStatus(200),
    );
    await request(app)
      .get("/")
      .expect(status as number);
  });
  it("denies paid work on quota storage error", async () => {
    mocks.getOrCreateSubscription.mockRejectedValue(Error("offline"));
    const app = express();
    app.get(
      "/",
      (req: any, _res, next) => {
        req.user = staff;
        next();
      },
      checkTokenQuota,
      (_req, res) => res.sendStatus(200),
    );
    await request(app).get("/").expect(503);
  });
});

it("never converts private practice to an assessment and checks membership at enrollment", () => {
  const cfg = '[{"org":"A","scenario":"s"}]';
  expect(assessmentOrg("A", "A", "s", cfg)).toBe("A");
  expect(assessmentOrg("A", "B", "s", cfg)).toBeNull();
  expect(assessmentOrg("A", "A", "unlisted", cfg)).toBeNull();
  expect(assessmentOrg("A", "A", "s", "{")).toBeNull();
  vi.stubEnv("SKILLS_COACH_MAPPINGS", cfg);
  expect(assessmentOrg("A", "A", "s", cfg)).toBeNull();
});
