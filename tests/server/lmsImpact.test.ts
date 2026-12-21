import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { impactSource } from "../../server/services/enterprise/review";
import {
  lmsConfig,
  checkLms,
  lmsImpact,
  type Assessment,
} from "../../server/services/enterprise/lmsImpact";

const query = vi.hoisted(() => vi.fn());
vi.mock("../../server/storage", () => ({ storage: {} }));
vi.mock("@shared/schema", async () => ({
  ...(await import("../../shared/schema/users")),
  ...(await import("../../shared/schema/scenarios")),
  ...(await import("../../shared/schema/conversations")),
  ...(await import("../../shared/schema/feedback")),
  ...(await import("../../shared/schema/review")),
}));
vi.mock("../../server/storage/db", async () => {
  const { drizzle } = await import("drizzle-orm/node-postgres");
  return { db: drizzle({ client: { query } as any }) };
});
const tenant = "bbbe0000-1111-4111-8111-111111111111";
const mapping = {
  id: "course",
  offering: "ext-7",
  scenario: "s",
  title: "Coaching",
  beforeDays: 10,
  afterDays: 10,
  targets: [
    { key: "listen", name: "Listening", job: "Sales", grade: "L1", target: 80 },
  ],
};
const config = {
  org: "A",
  tenant,
  origin: "https://connector.example",
  mappings: [mapping],
};
const completions = Array.from({ length: 5 }, (_, i) => ({
  objectId: tenant.slice(0, -1) + i,
  completedAt: "2026-01-10T12:00:00Z",
  department: "team",
  grade: "L1",
  job: "Sales",
}));
const snapshot = {
  version: 1,
  tenant,
  offering: "ext-7",
  complete: true,
  start: "2026-01-10T09:00:00Z",
  end: "2026-01-10T14:00:00Z",
  completions,
};
const request = vi.fn();
beforeEach(() => {
  vi.stubEnv("HRD_IMPACT_SOURCE", "lms");
  vi.stubEnv("HRD_LMS_CONFIG", JSON.stringify(config));
  vi.stubEnv("HRD_LMS_TOKEN", "server-only");
  vi.stubGlobal("fetch", request);
  request.mockImplementation(async () => Response.json(snapshot));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
it("does not fetch for a different organization, absent grant or unmapped selection", async () => {
  await impactSource("B", "reader");
  expect(query).not.toHaveBeenCalled();
  query
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [["s"]] });
  await impactSource("A", "reader");
  await impactSource("A", "reader", "unknown");
  expect(request).not.toHaveBeenCalled();
});
it("uses only scoped SELECTs and never writes or queries the local LMS mirror", async () => {
  query
    .mockResolvedValueOnce({ rows: [["s"]] })
    .mockResolvedValueOnce({ rows: [] });
  const result = await impactSource("A", "reader", "course");
  expect(result.report?.cells).toEqual([]);
  expect(request).toHaveBeenCalledWith(
    "https://connector.example/v1/offerings/ext-7/completions",
    expect.objectContaining({
      method: "GET",
      redirect: "error",
      cache: "no-store",
      headers: expect.objectContaining({ Authorization: "Bearer server-only" }),
    }),
  );
  expect(query).toHaveBeenCalledTimes(2);
  for (const [sql, params] of query.mock.calls) {
    expect(sql.text).toMatch(/^select/i);
    expect(sql.text).not.toMatch(
      /hrd_programs|hrd_completions|conversation_snapshot|detailed_feedback/,
    );
    expect(sql.text).toContain('"assessment_reviewers"."revoked_at" is null');
    expect(params).toEqual(expect.arrayContaining(["A", "reader", "s"]));
  }
  expect(query.mock.calls[1][0].text).toContain("directory.enabled");
  expect(query.mock.calls[1][1]).toContain(tenant);
});
it("removes revoked completions on the next read without disclosing identities", async () => {
  const observations: Assessment[] = completions.flatMap(({ objectId }, i) =>
    [8, 12].map((day) => {
      const at = new Date(Date.UTC(2026, 0, day));
      return {
        id: i + "-" + day,
        owner: "private-" + i,
        objectId,
        at,
        started: at,
        scenarioVersion: "v1",
        persona: "p",
        difficulty: 1,
        mode: "text",
        language: "ko",
        model: "m",
        rubric: "r",
        version: 1,
        scores: [{ category: "listen", score: day === 8 ? 2 : 4, maxScore: 5 }],
      };
    }),
  );
  const run = () =>
    lmsImpact(
      lmsConfig("A")!,
      new Set(["s"]),
      undefined,
      async () => observations,
    );
  const first = await run();
  expect(first.report?.cells[0]).toMatchObject({ n: 5, change: 40 });
  expect(JSON.stringify(first)).not.toMatch(
    /bbbe0000|private-|server-only|ext-7/,
  );
  request.mockResolvedValueOnce(
    Response.json({ ...snapshot, completions: completions.slice(1) }),
  );
  expect((await run()).report?.cells).toEqual([]);
  expect(request).toHaveBeenCalledTimes(2);
});
it("rejects partial, mismatched, duplicate, extra and out-of-period records", async () => {
  const read = vi.fn();
  for (const patch of [
    { complete: false },
    { offering: "other" },
    { tenant: completions[0].objectId },
    { completions: [...completions, completions[0]] },
    { completions: [{ ...completions[0], email: "hidden" }] },
    { completions: [{ ...completions[0], completedAt: snapshot.end }] },
  ]) {
    request.mockResolvedValueOnce(Response.json({ ...snapshot, ...patch }));
    await expect(
      lmsImpact(lmsConfig("A")!, new Set(["s"]), undefined, read),
    ).rejects.toMatchObject({
      status: 503,
      message: "LMS analysis unavailable",
    });
  }
  expect(read).not.toHaveBeenCalled();
});
it("never falls back to local data on an unavailable service or invalid settings", async () => {
  query.mockResolvedValue({ rows: [["s"]] });
  request.mockResolvedValueOnce(new Response("private", { status: 503 }));
  await expect(impactSource("A", "reader")).rejects.toMatchObject({
    status: 503,
  });
  vi.stubEnv("HRD_LMS_CONFIG", "{}");
  await expect(impactSource("A", "reader")).rejects.toMatchObject({
    status: 503,
  });
  expect(query).toHaveBeenCalledTimes(1);
});

it("checks configuration offline and only probes an explicitly selected mapping", async () => {
  expect(await checkLms("A")).toEqual({ config: "ok", connector: "unchecked" });
  await expect(checkLms("B", "course")).rejects.toMatchObject({ status: 503 });
  await expect(checkLms("A", "wrong")).rejects.toMatchObject({ status: 503 });
  expect(request).not.toHaveBeenCalled();
  expect(await checkLms("A", "course")).toEqual({ config: "ok", connector: "ok" });
  expect(request).toHaveBeenCalledTimes(1);
  expect(query).not.toHaveBeenCalled();
});

it("rejects conflicting targets before retrieving any learner information", async () => {
  vi.stubEnv("HRD_LMS_CONFIG", JSON.stringify({
    ...config, mappings: [{ ...mapping, targets: [...mapping.targets, ...mapping.targets] }],
  }));
  await expect(checkLms("A")).rejects.toMatchObject({ status: 503 });
  await expect(lmsImpact(lmsConfig("A")!, new Set(["s"]), undefined, vi.fn()))
    .rejects.toMatchObject({ status: 503 });
  expect(request).not.toHaveBeenCalled();
});

it("skips assessment reads below the reporting threshold", async () => {
  request.mockResolvedValueOnce(Response.json({ ...snapshot, completions: completions.slice(1) }));
  const read = vi.fn();
  const result = await lmsImpact(lmsConfig("A")!, new Set(["s"]), undefined, read);
  expect(result.report?.cells).toEqual([]);
  expect(read).not.toHaveBeenCalled();
});

it("rejects ambiguous identity links in both directions without returning identifiers", async () => {
  const first = { objectId: completions[0].objectId, owner: "user" };
  for (const second of [
    { objectId: first.objectId.toUpperCase(), owner: "other" },
    { objectId: completions[1].objectId, owner: first.owner },
  ]) {
    const read = async () => [first, second] as Assessment[];
    await expect(lmsImpact(lmsConfig("A")!, new Set(["s"]), undefined, read))
      .rejects.toMatchObject({ status: 503, message: "LMS analysis unavailable" });
  }
});
