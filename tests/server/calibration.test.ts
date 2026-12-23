import { it, expect, vi, afterEach, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import {
  snapshot,
  validateRatings,
  metrics,
  evidence,
  concordance,
} from "../../server/services/enterprise/calibration";
import router from "../../server/routes/calibration";
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  user: vi.fn(),
  sources: vi.fn(),
  ai: vi.fn(),
}));
vi.mock("../../server/storage", () => ({ storage: { getUser: mocks.user } }));
vi.mock("../../server/storage/db", () => ({ pool: { query: mocks.query } }));
vi.mock("../../server/services/enterprise/review", () => ({
  calibrationSources: mocks.sources,
}));
vi.mock("../../server/services/enterprise/roleplayGateway", () => ({
  gatewayFeedback: mocks.ai,
}));
vi.mock("../../server/services/enterprise/coachGateway", () => ({
  redact: () => ({ value: "filtered" }),
}));
const raw = {
  id: "r",
  scenario: "a",
  version: "1",
  title: "면담",
  run: "run",
  rubric: {
    id: "rubric",
    version: 2,
    dimensions: [{ key: "ask", name: "질문", minScore: 1, maxScore: 5 }],
  },
  turns: [
    { sender: "ai", message: "어렵습니다" },
    { sender: "user", message: "어떤 점이 어려우신가요?" },
  ],
  model: {
    model: "private-judge",
    provider: "enterprise-gateway",
    language: "ko",
    inputHash: "a".repeat(64),
  },
  scores: [{ category: "ask", score: 4 }],
  details: [
    { category: "ask", evidence: [{ turnIndex: 1, quote: "어떤 점이" }] },
  ],
  prompt: { dimensions: [{ key: "ask", evaluationPrompt: "hidden prompt" }] },
};
const c = snapshot(raw)!;
function rate(score: number, turn = 1) {
  return [{ key: "ask", score, turn }];
}
const app = express();
app.use(
  express.json(),
  (req: any, res, next) => {
    req.user = { id: "reviewer", role: "admin" };
    next();
  },
  router,
);
beforeEach(() => {
  vi.stubEnv("ASSESSMENT_CALIBRATION", "true");
  vi.stubEnv("ROLEPLAY_GATEWAY_ENABLED", "true");
  vi.stubEnv("CALIBRATION_REPEAT", "true");
  vi.spyOn(console, "info").mockImplementation(() => {});
  mocks.user.mockResolvedValue({
    id: "reviewer",
    role: "admin",
    assignedCategoryId: "cat",
    assignedOrganizationId: "org",
    isActive: true,
  });
  mocks.sources.mockResolvedValue([raw]);
  mocks.query.mockResolvedValue({ rows: [] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});
it("rejects missing dimensions, out-of-range scores and non-learner evidence", () => {
  expect(snapshot({ ...raw, scores: [] })).toBeNull();
  expect(
    snapshot({ ...raw, scores: [{ category: "ask", score: 9 }] }),
  ).toBeNull();
  for (const input of [
    rate(6),
    rate(3, 0),
    rate(4, 9),
    [],
    [...rate(3), ...rate(4)],
  ])
    expect(validateRatings(c, input)).toBeNull();
  expect(evidence(c, "ask")).toBe(1);
  expect(
    evidence(
      {
        ...c,
        details: [
          { category: "ask", evidence: [{ turnIndex: 1, quote: "없는 발화" }] },
        ],
      },
      "ask",
    ),
  ).toBeNull();
});
it("normalizes scale ranges and weights reports equally, not individual raters", () => {
  const rows = metrics([
    { c, humans: [rate(1), rate(3)], repeats: [rate(2), rate(4)] },
    { c, humans: [rate(5), rate(5), rate(5)], repeats: [] },
  ]);
  expect(rows[0]).toMatchObject({
    n: 2,
    mae: 37.5,
    bias: 12.5,
    paired: 2,
    exact: 50,
    humanGap: 25,
    repeated: 1,
    repeatGap: 25,
  });
});
it("keeps distinct models separate and unknown comparisons null", () => {
  const other = snapshot({ ...raw, model: { model: "other" } })!;
  const rows = metrics(
    [c, other].map((c) => ({ c, humans: [rate(4)], repeats: [] })),
  );
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    mae: 0,
    bias: 0,
    exact: null,
    humanGap: null,
    repeatGap: null,
  });
});
const human = {
  feedback_id: c.id,
  revision: c.revision,
  kind: "human",
  mine: true,
  ratings: rate(3),
};
it("applies live scope and does not leak scores or the prompt before submission", async () => {
  mocks.query.mockResolvedValue({ rows: [{ ...human, mine: false }] });
  const res = await request(app).get("/r").expect(200);
  expect(mocks.sources).toHaveBeenCalledWith("org", "reviewer", "cat", "r");
  expect(res.body.comparison).toBeNull();
  expect(res.text).not.toMatch(/private-judge|hidden prompt|어떤 점이/);
  expect((await request(app).get("/")).body.metrics).toEqual([]);
});
it("hides missing grants and inactive reviewers", async () => {
  mocks.sources.mockResolvedValueOnce([]);
  await request(app).get("/r").expect(404);
  mocks.user.mockResolvedValueOnce({ role: "admin", isActive: false });
  await request(app).get("/r").expect(403);
  await request(app).get("/r?org=other").expect(403);
  expect(mocks.query).not.toHaveBeenCalled();
});
it("refuses stale and duplicate reviews", async () => {
  const post = (revision: string) =>
    request(app)
      .post("/r/rate")
      .set("X-Calibration", "1")
      .send({ revision, ratings: rate(3) });
  await post("0".repeat(64)).expect(409);
  expect(mocks.query).not.toHaveBeenCalled();
  mocks.query
    .mockResolvedValueOnce({ rowCount: 1 })
    .mockResolvedValueOnce({ rowCount: 0 });
  await post(c.revision).expect(201);
  await post(c.revision).expect(409);
});
it("allows comparison only for a matching submission", async () => {
  mocks.query.mockResolvedValueOnce({ rows: [human] });
  const r = await request(app).get("/r").expect(200);
  expect(r.body.comparison).toMatchObject({
    ai: [4],
    humanMeans: [3],
    aiEvidence: [1],
    remaining: 2,
  });
  expect(r.text).not.toContain("hidden prompt");
});
it("does not dispatch a repeat without an independent rating or a unique slot", async () => {
  const repeat = () =>
    request(app)
      .post("/r/repeat")
      .set("X-Calibration", "1")
      .send({ slot: 1, revision: c.revision });
  await repeat().expect(409);
  mocks.query
    .mockResolvedValueOnce({ rows: [human] })
    .mockResolvedValueOnce({ rowCount: 0 });
  await repeat().expect(409);
  expect(mocks.ai).not.toHaveBeenCalled();
});
it("withholds small or constant CCC and penalizes systematic shifts", () => {
  const scores = [1, 2, 3, 4, 5, 1, 2, 3, 4, 5];
  expect(concordance([1, 2], [1, 2])).toBeNull();
  expect(
    concordance(
      scores,
      scores.map(() => 3),
    ),
  ).toBeNull();
  expect(concordance(scores, scores)).toBe(1);
  expect(
    concordance(
      scores,
      scores.map((v) => 6 - v),
    ),
  ).toBe(-1);
  expect(
    concordance(
      scores,
      scores.map((v) => v + 1),
    ),
  ).toBe(0.8);
});
it("stores a repeat separately without updating the production assessment", async () => {
  mocks.query
    .mockResolvedValueOnce({ rows: [human] })
    .mockResolvedValueOnce({ rowCount: 1 })
    .mockResolvedValueOnce({ rowCount: 1 });
  mocks.ai.mockResolvedValue({
    model: c.model.model,
    data: {
      scores: [{ category: "ask", score: 4, evidence: [{ turnIndex: 1 }] }],
    },
  });
  await request(app)
    .post("/r/repeat")
    .set("X-Calibration", "1")
    .send({ slot: 1, revision: c.revision })
    .expect(201);
  expect(mocks.ai.mock.calls[0][4]).toEqual({
    org: "org",
    hash: c.model.inputHash,
  });
  expect(mocks.query.mock.calls.at(-1)?.[0]).toContain(
    "update assessment_repeats",
  );
  expect(
    mocks.query.mock.calls.some(([q]) => /update feedbacks/i.test(q)),
  ).toBe(false);
});
