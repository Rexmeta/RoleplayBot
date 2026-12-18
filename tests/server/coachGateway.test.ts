import { it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  redact,
  dispatchGateway,
  prepareGateway,
  reserveGateway,
  gatewayReport,
} from "../../server/services/enterprise/coachGateway";
const saved = vi.hoisted(() => vi.fn());
vi.mock("../../server/storage/db", () => ({
  db: {
    update: () => ({
      set: (row: unknown) => {
        saved(row);
        return { where: async () => [] };
      },
    }),
    select: () => ({
      from: () => ({ where: () => ({ groupBy: async () => [] }) }),
    }),
  },
}));
vi.mock("@shared/schema", () => ({ coachGatewayUsage: {} }));
const network = vi.fn();
function setup(destination = "internal", mode = "internal-only") {
  vi.stubEnv(
    "COACH_GATEWAY_CONFIG",
    JSON.stringify({
      targets: [
        {
          alias: "a",
          destination,
          endpoint: "https://ai.example/v1/chat/completions",
          model: "local-v2",
          keyEnv: "COACH_KEY_LOCAL",
          inputUsdPerMillion: 2,
          outputUsdPerMillion: 5,
        },
      ],
      organizations: [
        { org: "org", mode, monthlyCalls: 2, replay: "a", evaluation: "a" },
      ],
    }),
  );
}
const prepare = () =>
  prepareGateway("org", "replay", [
    { role: "user", content: "연락처 010-1234-5678" },
  ])!;
beforeEach(() => {
  vi.stubGlobal("fetch", network);
  vi.stubEnv("COACH_GATEWAY_ENABLED", "true");
  vi.stubEnv("COACH_KEY_LOCAL", "private");
  setup();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
it("rejects absent policies, external routing under internal-only, missing keys and broken settings", () => {
  expect(() => prepareGateway("x", "evaluation", [])).toThrow();
  setup("external");
  expect(prepare).toThrow();
  setup("external", "approved");
  expect(prepare().t.destination).toBe("external");
  vi.stubEnv("COACH_KEY_LOCAL", "");
  expect(prepare).toThrow();
  vi.stubEnv("COACH_GATEWAY_CONFIG", "{");
  expect(prepare).toThrow();
  vi.stubEnv("COACH_GATEWAY_ENABLED", "false");
  expect(prepare).toThrow();
  vi.stubEnv("COACH_GATEWAY_CONFIG", undefined);
  expect(prepare()).toBeNull();
  expect(network).not.toHaveBeenCalled();
});
it("masks common identifiers in Korean text", () => {
  expect(
    redact(
      "메일 aa+test@example.kr 전화 +82 10 1234 5678, 900101-1234567 및 4111 1111 1111 1111",
    ),
  ).toEqual({
    count: 4,
    value: "메일 [MASKED] 전화 [MASKED], [MASKED] 및 [MASKED]",
  });
});
it("reserves under a lock and rejects before insertion at the org cap", async () => {
  const insert = vi.fn();
  let calls = 2;
  const execute = vi.fn();
  const tx = {
    execute,
    select: () => ({ from: () => ({ where: () => [{ calls }] }) }),
    insert: () => ({ values: insert }),
  } as any;
  await expect(reserveGateway(tx, prepare())).rejects.toMatchObject({
    status: 429,
  });
  expect(execute).toHaveBeenCalledOnce();
  expect(insert).not.toHaveBeenCalled();
  calls = 1;
  await reserveGateway(tx, prepare());
  expect(insert.mock.calls[0][0]).toMatchObject({
    org: "org",
    masked: 1,
    feature: "replay",
  });
  expect(insert.mock.calls[0][0]).not.toHaveProperty("body");
});
it("uses the configured model, prevents redirects, masks both directions and prices reported tokens", async () => {
  network.mockResolvedValue({
    ok: true,
    json: async () => ({
      choices: [{ message: { content: "질문 test@example.com" } }],
      usage: { prompt_tokens: 100, completion_tokens: 20 },
    }),
  });
  expect(await dispatchGateway(prepare())).toBe("질문 [MASKED]");
  const [url, options] = network.mock.calls[0];
  expect(url).toBe("https://ai.example/v1/chat/completions");
  expect(options.redirect).toBe("error");
  expect(JSON.parse(options.body)).toMatchObject({
    model: "local-v2",
    messages: [{ role: "user", content: "연락처 [MASKED]" }],
  });
  expect(saved).toHaveBeenCalledWith({
    state: "success",
    costUsd: "0.000300000",
    inputTokens: 100,
    outputTokens: 20,
  });
});
it("does not expose errors, retry or claim zero cost without token counts", async () => {
  network.mockRejectedValueOnce(Error("private"));
  await expect(dispatchGateway(prepare())).rejects.toThrow(
    /^Coach gateway unavailable$/,
  );
  expect(network).toHaveBeenCalledOnce();
  expect(saved).toHaveBeenCalledWith({ state: "failed" });
  network.mockResolvedValue({
    ok: true,
    json: async () => ({ choices: [{ message: { content: "대화" } }] }),
  });
  await dispatchGateway(prepare());
  expect(saved).toHaveBeenLastCalledWith(
    expect.objectContaining({ costUsd: null }),
  );
});
it("returns only safe route metadata", async () => {
  expect(await gatewayReport("org")).toEqual({
    mode: "internal-only",
    monthlyCalls: 2,
    rows: [],
    replay: { model: "local-v2", destination: "internal" },
    evaluation: { model: "local-v2", destination: "internal" },
  });
});
