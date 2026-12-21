import express from "express";
import request from "supertest";
import { vi, it, expect, afterEach, beforeEach } from "vitest";
import { createHash } from "node:crypto";
import { library } from "../../server/services/coaching/policy";
import coach from "../../server/routes/skillsCoach";
const mocks = vi.hoisted(() => ({
  queue: [] as unknown[][],
  write: vi.fn(),
  call: vi.fn(),
  messages: vi.fn(),
  actor: vi.fn(),
}));
vi.mock("../../server/storage/db", () => ({
  db: {
    select: () => {
      const q: any = {
        innerJoin: () => q,
        from: () => q,
        where: () => q,
        orderBy: () => q,
        limit: () => q,
        then: (resolve: any) => resolve(mocks.queue.shift()),
      };
      return q;
    },
    update: () => ({
      set: (data: any) => {
        mocks.write(data);
        return { where: () => ({ returning: async () => [{ id: "t" }] }) };
      },
    }),
  },
}));
vi.mock("@shared/schema", () =>
  Object.fromEntries(
    [
      "users",
      "organizations",
      "personaRuns",
      "feedbacks",
      "scenarioRuns",
      "scenarios",
      "coachAttempts",
      "coachTasks",
    ].map((k) => [k, {}]),
  ),
);
vi.mock("../../server/storage", () => ({
  storage: {
    getChatMessagesByPersonaRun: mocks.messages,
    getUser: mocks.actor,
    getOrganization: async () => ({isActive:true}),
    getPersonaRun: async () => ({ personaSnapshot: {} }),
    getScenarioRun: async () => ({ userId: "me", scenarioSnapshot: {} }),
  },
}));
vi.mock("../../server/routes/routerHelpers", () => ({
  asyncHandler: (fn: any) => (req: any, res: any, next: any) =>
    fn(req, res).catch(next),
  createHttpError: (status: number) => Object.assign(Error(), { status }),
}));
vi.mock("../../server/services/conversationLedger/transcript", () => ({
  usesLedger: () => false,
  ledgerRuntimeBinding: async () => null,
}));
vi.mock("../../server/middleware/tokenQuotaMiddleware", () => ({
  checkTokenQuota: (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../../server/services/aiServiceFactory", () => ({
  getAIServiceForFeature: async () => ({ generateText: mocks.call }),
}));
const app = express();
app.use(
  express.json(),
  (req: any, _res, next) => {
    req.user = { id: "me", role: "operator" };
    next();
  },
  coach,
);
app.use((e: any, _req: any, res: any, _next: any) =>
  res.sendStatus(e.status || 500),
);
const config = JSON.stringify([
  {
    org: "o",
    scenario: "s",
    key: "a",
    skill: "explore",
    weight: 1,
    target: 90,
  },
]);
const snapshot = [
  { sender: "ai", message: "요청이 겹쳤어요." },
  { sender: "user", message: "시간을 관리하세요." },
];
const score = {
  category: "a",
  score: 1,
  maxScore: 5,
  evidence: [{ turnIndex: 1, quote: "시간을 관리" }],
};
const row = {
  scenario: "s",
  runId: "r",
  snapshot,
  scores: [score],
  details: [score],
};
const revision = createHash("sha256")
  .update(
    JSON.stringify([
      row,
      library(config, "o", "s"),
      [
        [null, null],
        [null, null],
      ],
    ]),
  )
  .digest("hex");
function prep(extra = {}) {
  mocks.queue.push(
    [{ org: "o" }],
    [
      {
        task: {
          id: "t",
          sceneId: "v1-0-1",
          kind: "transfer",
          dueAt: new Date(0),
          calls: 0,
          ...extra,
        },
        key: "a",
        rehearsal: "어느 요청이 가장 급했나요?",
        hinted: true,
        revision,
        runId: "r",
      },
    ],
    [row],
  );
}
beforeEach(() => {
  vi.stubEnv("SKILLS_COACH_PLANS_ENABLED", "true");
  vi.stubEnv("SKILLS_COACH_MAPPINGS", config);
  mocks.messages.mockResolvedValue(snapshot);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  mocks.queue.length = 0;
});
it("hides scheduled tasks and rejects early submissions before any model call", async () => {
  const future = { dueAt: new Date(Date.now() + 86400000) };
  prep(future);
  await request(app).get("/tasks/t").expect(404);
  prep(future);
  await request(app).post("/tasks/t").send({ answer: "응답" }).expect(409);
  expect(mocks.write).not.toHaveBeenCalled();
  expect(mocks.call).not.toHaveBeenCalled();
});
it("does not return hint, source or rubric for transfer", async () => {
  prep();
  const r = await request(app).get("/tasks/t").expect(200);
  expect(Object.keys(r.body).sort()).toEqual([
    "cue",
    "dueAt",
    "id",
    "kind",
    "state",
  ]);
});
it("refuses unowned tasks and changed transcripts", async () => {
  mocks.queue.push([{ org: "o" }], []);
  await request(app).get("/tasks/t").expect(404);
  prep();
  mocks.messages.mockResolvedValue([]);
  await request(app).get("/tasks/t").expect(404);
});
it("saves the first answer before grading and does not grade a repeat", async () => {
  const answer = "어떤 요청이 가장 큰 영향을 줬나요?";
  const result = {
    status: "met",
    quote: "어떤 요청",
    feedback: "질문했습니다.",
  };
  prep();
  prep();
  mocks.call.mockResolvedValue(JSON.stringify(result));
  await request(app).post("/tasks/t").send({ answer }).expect(200, result);
  expect(mocks.write.mock.calls[0][0].answer).toBe(answer);
  expect(mocks.write.mock.calls[1][0].result).toEqual(result);
  prep({ result, answer });
  await request(app).post("/tasks/t").send({ answer }).expect(200, result);
  expect(mocks.call).toHaveBeenCalledTimes(1);
});

it("blocks unconfigured organizations before saving an answer or calling legacy AI", async () => {
  vi.stubEnv("COACH_GATEWAY_ENABLED", "true");
  vi.stubEnv("COACH_GATEWAY_CONFIG", '{"organizations":[],"targets":[]}');
  prep();
  await request(app).post("/tasks/t").send({answer:"재연습"}).expect(403);
  expect(mocks.write).not.toHaveBeenCalled();
  expect(mocks.call).not.toHaveBeenCalled();
});
it("restricts usage to live staff in their own organization", async () => {
  const staff = {id:"me",isActive:true,role:"operator",organizationId:"o"};
  mocks.actor.mockResolvedValue(staff);
  await request(app).get("/gateway/usage?org=another").expect(403);
  mocks.actor.mockResolvedValue({...staff,assignedCategoryId:"limited"});
  await request(app).get("/gateway/usage").expect(403);
  mocks.actor.mockResolvedValue({...staff,isActive:false});
  await request(app).get("/gateway/usage").expect(403);
  mocks.actor.mockResolvedValue(staff);
  await request(app).get("/gateway/usage").expect(404);
});

it("shows the source and actual rehearsal only after a graded transfer",async()=>{
 const answer="사양 변경이 어느 단계에 영향을 줬나요?";
 const result={status:"practice",quote:"어느 단계에",feedback:"확인"};
 for(const fields of [{answer,calls:1},{answer,result,kind:"review"}]){
 prep(fields);
 const r=await request(app).get("/tasks/t").expect(200);
 expect(r.body.reflection).toBeUndefined();
 expect(r.text).not.toContain("시간을 관리");
 }
 prep({answer,result});
 const r=await request(app).get("/tasks/t").expect(200);
 expect(r.body.reflection).toMatchObject({name:"원인 탐색",original:snapshot[1].message,quote:"시간을 관리",cue:snapshot[0].message,rehearsal:"어느 요청이 가장 급했나요?",hinted:true});
 expect(r.body.result).toEqual(result);
 expect(mocks.call).not.toHaveBeenCalled();
});
it("rechecks stored quotes on both read and idempotent resubmission",async()=>{
 const answer="고객이 사양을 바꿔서";
 const result={status:"met",quote:answer,feedback:"틀린 판정"};
 prep({answer,result});
 const r=await request(app).get("/tasks/t").expect(200);
 expect(r.body.result.status).toBe("uncertain");
 prep({answer,result});
 const post=await request(app).post("/tasks/t").send({answer}).expect(200);
 expect(post.body).toEqual(r.body.result);
 expect(mocks.call).not.toHaveBeenCalled();
});
