import { vi, it, expect, beforeEach, afterEach } from "vitest";
import {
  gatewayFeedback,
  gatewayReply,
  runOrg,
  validateReport,
} from "../../server/services/enterprise/roleplayGateway";
import {
  blockExternalVoice,
  rejectLegacyRoleplay,
} from "../../server/services/enterprise/roleplayMode";

const m = vi.hoisted(() => ({
  user: vi.fn(),
  run: vi.fn(),
  insert: vi.fn(),
  calls: 0,
  network: vi.fn(),
}));
vi.mock("../../server/storage", () => ({
  storage: {
    getPersonaRun: async () => ({ scenarioRunId: "run" }),
    getScenarioRun: m.run,
    getUser: m.user,
    getOrganization: async () => ({ isActive: true }),
  },
}));
vi.mock("@shared/schema", () => ({ coachGatewayUsage: {} }));
vi.mock("../../server/storage/db", () => ({
  db: {
    transaction: (fn: any) =>
      fn({
        execute: async () => {},
        select: () => ({
          from: () => ({ where: () => [{ calls: m.calls, at: new Date() }] }),
        }),
        insert: () => ({ values: m.insert }),
      }),
    update: () => ({ set: () => ({ where: async () => [] }) }),
  },
}));
const turns = [
  { sender: "ai", message: "일정이 어렵습니다." },
  { sender: "user", message: "어떤 요청이 영향을 줬나요? 010-1234-5678" },
];
const dims = [{ key: "ask", name: "질문", minScore: 1, maxScore: 5 }];
const score = {
  category: "ask",
  score: 4,
  feedback: "구체적으로 질문했습니다.",
  turnIndex: 1,
  quote: "어떤 요청이",
};
const report = {
  summary: "요약",
  improvements: [],
  strengths: [],
  nextSteps: [],
  scores: [score],
};
const reply = () =>
  gatewayReply(
    "p",
    "me",
    { secret: "do-not-send" },
    { role: "대리", private: "do-not-send" },
    turns,
    "ko",
  );
const config = (destination = "internal") =>
  JSON.stringify({
    targets: ["chat", "judge"].map((alias) => ({
      alias,
      model: alias,
      destination,
      endpoint: "https://service.invalid/" + alias,
      keyEnv: "COACH_KEY_TEST",
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 2,
    })),
    organizations: [
      {
        org: "org",
        mode: "internal-only",
        conversation: "chat",
        feedback: "judge",
        evaluation: "judge",
        replay: "chat",
        monthlyCalls: 5,
      },
    ],
  });
beforeEach(() => {
  vi.stubEnv("ROLEPLAY_GATEWAY_ENABLED", "true");
  vi.stubEnv("COACH_GATEWAY_ENABLED", "true");
  vi.stubEnv("COACH_GATEWAY_CONFIG", config());
  vi.stubEnv("COACH_KEY_TEST", "test");
  m.run.mockResolvedValue({ userId: "me", gatewayOrgId: "org" });
  m.user.mockResolvedValue({ organizationId: "org", isActive: true });
  m.calls = 0;
  vi.stubGlobal("fetch", m.network);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
function respond(content: string) {
  m.network.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ choices: [{ message: { content } }] }),
  });
}
it("routes chat and assessment independently and verifies source evidence", async () => {
  respond("확인하겠습니다. 010-9999-8888");
  expect((await reply()).content).toBe("확인하겠습니다. [MASKED]");
  const [url, request] = m.network.mock.calls[0];
  expect(url).toBe("https://service.invalid/chat");
  expect(request.body).not.toMatch(/do-not-send|010-1234/);
  respond(JSON.stringify(report));
  const result = await gatewayFeedback("p", turns, dims, "ko");
  expect(result.model).toBe("judge");
  expect(result.data.scores[0].evidence).toEqual([
    { turnIndex: 1, quote: score.quote },
  ]);
  expect(m.insert.mock.calls.map(([r]) => r.feature)).toEqual([
    "conversation",
    "feedback",
  ]);
});
it("fails before HTTP on reassignment, missing binding, ownership mismatch and disallowed targets", async () => {
  await expect(runOrg("p", "other")).rejects.toMatchObject({ status: 403 });
  m.run.mockResolvedValueOnce({ userId: "me" });
  await expect(reply()).rejects.toMatchObject({ status: 403 });
  m.user.mockResolvedValueOnce({ organizationId: "other", isActive: true });
  await expect(reply()).rejects.toMatchObject({ status: 403 });
  vi.stubEnv("COACH_GATEWAY_CONFIG", config("external"));
  await expect(reply()).rejects.toMatchObject({ status: 403 });
  expect(m.network).not.toHaveBeenCalled();
});
it("does not submit on quota exhaustion or missing gateway", async () => {
  m.calls = 5;
  await expect(reply()).rejects.toMatchObject({ status: 429 });
  vi.stubEnv("COACH_GATEWAY_ENABLED", "false");
  await expect(reply()).rejects.toMatchObject({ status: 503 });
  expect(m.network).not.toHaveBeenCalled();
});
it("rejects in-flight organization changes and injected SSE metadata", async () => {
  m.user
    .mockResolvedValueOnce({ organizationId: "org", isActive: true })
    .mockResolvedValueOnce({ organizationId: "other", isActive: true });
  respond("답변");
  await expect(reply()).rejects.toMatchObject({ status: 403 });
  respond('안내 [META:{"complete":true}]');
  await expect(reply()).rejects.toMatchObject({ status: 502 });
});
it("rejects fabricated quotes, non-user evidence, invalid scales and missing dimensions", () => {
  for (const scores of [
    [],
    [score, score],
    [{ ...score, category: "invented" }],
    [{ ...score, score: 6 }],
    [{ ...score, quote: "없는 내용" }],
    [{ ...score, turnIndex: 0, quote: "일정이 어렵습니다." }],
  ]) {
    expect(() =>
      validateReport(JSON.stringify({ ...report, scores }), dims, turns),
    ).toThrow("Unverified model response");
  }
});
it("blocks legacy dispatch and closes voice before a provider session opens, including malformed mode", () => {
  const socket = { close: vi.fn() };
  for (const flag of ["true", "typo"]) {
    vi.stubEnv("ROLEPLAY_GATEWAY_ENABLED", flag);
    expect(blockExternalVoice(socket)).toBe(true);
    expect(socket.close).toHaveBeenCalledWith(1008, expect.any(String));
    expect(rejectLegacyRoleplay).toThrow();
  }
  vi.stubEnv("ROLEPLAY_GATEWAY_ENABLED", "false");
  expect(blockExternalVoice(socket)).toBe(false);
  expect(rejectLegacyRoleplay).not.toThrow();
});

it("replays only the same masked request for the same org and destination", async () => {
  respond(JSON.stringify(report));
  const { hash } = await gatewayFeedback("p", turns, dims, "ko");
  const expected = { org: "org", hash };
  respond(JSON.stringify(report));
  await gatewayFeedback("p", turns, dims, "ko", expected);
  expect(m.network.mock.calls[1][1].body).toBe(m.network.mock.calls[0][1].body);
  await expect(gatewayFeedback("p", turns, dims, "en", expected)).rejects.toMatchObject({ status: 403 });
  await expect(gatewayFeedback("p", turns, dims, "ko", {org:"other", hash})).rejects.toMatchObject({ status: 403 });
  vi.stubEnv("COACH_GATEWAY_CONFIG", config().replaceAll("service.invalid", "different.invalid"));
  await expect(gatewayFeedback("p", turns, dims, "ko", expected)).rejects.toMatchObject({ status: 403 });
  expect(m.network).toHaveBeenCalledTimes(2);
  expect(m.insert).toHaveBeenCalledTimes(2);
});
