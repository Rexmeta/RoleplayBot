import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const mockStore = vi.hoisted(() => {
  let profileLanguage = "ko";
  let scenarioRun: any;
  let personaRun: any;

  return {
    get profileLanguage() { return profileLanguage; },
    set profileLanguage(value: string) { profileLanguage = value; },
    get personaRun() { return personaRun; },
    set personaRun(value: any) { personaRun = value; },
    get scenarioRun() { return scenarioRun; },
    set scenarioRun(value: any) { scenarioRun = value; },
    getUser: vi.fn(async () => ({ id: "user-1", name: "Test User", preferredLanguage: profileLanguage })),
    getUserPersonaById: vi.fn(async () => ({
      id: "persona-1",
      name: "Test Persona",
      isPublic: true,
      personality: {},
    })),
    getUserScenarioRuns: vi.fn(async () => []),
    createScenarioRun: vi.fn(async (run: any) => {
      scenarioRun = { ...run, id: "scenario-run-1" };
      return scenarioRun;
    }),
    createPersonaRun: vi.fn(async (run: any) => {
      personaRun = { ...run, id: "persona-run-1", turnCount: 0, status: "active" };
      return personaRun;
    }),
    incrementUserPersonaChatCount: vi.fn(async () => undefined),
    createChatMessage: vi.fn(async () => undefined),
    getPersonaRun: vi.fn(async () => personaRun),
    getScenarioRun: vi.fn(async () => scenarioRun),
    getChatMessagesByPersonaRun: vi.fn(async () => []),
  };
});

vi.mock("../../server/storage", () => ({ storage: mockStore }));
vi.mock("../../server/services/personaSceneGenerator", () => ({
  generateSceneOpeningLine: vi.fn(async () => "Hello!"),
}));
vi.mock("../../server/services/conversationContextBuilder", () => ({
  normalizeProfileName: vi.fn((name: string) => name),
  parseJoinModeSpeakerSegments: vi.fn(),
}));
vi.mock("../../server/services/fileManager", () => ({
  fileManager: { getAllScenarios: vi.fn(async () => []) },
}));
vi.mock("../../server/services/conversationLedger/enrollment", () => ({
  ledgerRolloutEnabled: vi.fn(() => false),
  enrollNewWebRun: vi.fn(),
}));
vi.mock("../../server/services/conversationLedger/transcript", () => ({
  usesLedger: vi.fn(() => false),
  ledgerRuntimeBinding: vi.fn(async () => null),
}));
vi.mock("../../server/services/conversationLedger/textTurn", () => ({
  beginLedgerTextTurn: vi.fn(),
}));
vi.mock("../../server/services/voice/recognitionEvidence", () => ({
  listRecognitionEvidence: vi.fn(),
  confirmRecognition: vi.fn(),
}));
vi.mock("../../server/services/aiServiceFactory", () => ({
  generateAIResponse: vi.fn(),
  generateStreamingAIResponse: vi.fn(),
}));
vi.mock("../../server/services/feedbackGenerationService", () => ({
  enqueueFeedbackJob: vi.fn(),
  getFeedbackJobStatus: vi.fn(),
  resetFeedbackJob: vi.fn(),
}));
vi.mock("../../server/services/simulation/simulationEngine", () => ({
  setSessionState: vi.fn(),
  getSessionState: vi.fn(() => null),
  applySimulationPatch: vi.fn(),
  checkIncidentCooldown: vi.fn(),
  recordIncidentCooldown: vi.fn(),
  getSessionHarnessConfig: vi.fn(),
  getSessionEvaluationHarness: vi.fn(),
  getSessionFlowGraph: vi.fn(),
}));
vi.mock("../../server/services/simulation/harnessReader", () => ({
  applyHarnessToSession: vi.fn(),
  readScenarioHarness: vi.fn(),
}));
vi.mock("../../server/services/simulation/evaluateUserResponse", () => ({
  evaluateUserResponse: vi.fn(),
}));
vi.mock("../../server/services/simulation/simulationRules", () => ({
  buildRuleFallbackPatch: vi.fn(),
  resolveStageTransition: vi.fn(),
  inferIncidentCandidate: vi.fn(),
  evaluateIncidentProbability: vi.fn(),
}));
vi.mock("../../server/services/simulation/simulationPrompt", () => ({
  buildSimulationStateBlock: vi.fn(),
}));
vi.mock("../../server/services/simulation/simulationToolHandler", () => ({
  handleToolCall: vi.fn(),
}));
vi.mock("../../server/services/scenarios/organizationOverride", () => ({
  captureOrganizationRunSnapshot: vi.fn(),
  resolveConversationOrganization: vi.fn(),
}));
vi.mock("../../server/services/personaX/personaXPrompt", () => ({
  buildPersonaXTextScenario: vi.fn(),
  personaXInputFromRun: vi.fn(),
}));
vi.mock("../../server/middleware/tokenQuotaMiddleware", () => ({
  checkTokenQuota: vi.fn(),
}));
vi.mock("../../server/services/runtimeScenario", () => ({
  EVALUATION_CRITERIA_SNAPSHOT_KEY: "evaluationCriteriaSnapshot",
  assertImportedSnapshotComplete: vi.fn(),
  buildRuntimePersonaProfile: vi.fn(),
  findRuntimePersona: vi.fn(),
  resolveRuntimeScenario: vi.fn(() => null),
}));
vi.mock("../../server/routes/routerHelpers", () => ({
  asyncHandler: (handler: any) => (req: any, res: any, next: any) =>
    Promise.resolve(handler(req, res, next)).catch(next),
  createHttpError: (status: number, message: string) => Object.assign(new Error(message), { status }),
  verifyConversationOwnership: vi.fn(),
  verifyPersonaRunOwnership: vi.fn(async () => ({ personaRun: mockStore.personaRun, scenarioRun: mockStore.scenarioRun })),
  checkAndCompleteScenario: vi.fn(),
  buildFreeChatPersona: vi.fn(),
  buildFreeChatScenario: vi.fn(),
  generateAndSaveFeedback: vi.fn(),
  loadEvaluationCriteria: vi.fn(),
}));

import createUserRouter from "../../server/routes/user";
import createConversationsRouter from "../../server/routes/conversations";

function adminAuth(req: any, _res: any, next: any) {
  req.user = { id: "user-1", role: "admin" };
  next();
}

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(createUserRouter(adminAuth));
  app.use("/api/conversations", createConversationsRouter(adminAuth));
  app.use((error: any, _req: any, res: any, _next: any) => {
    res.status(error.status ?? 500).json({ error: error.message });
  });
  return app;
}

describe("PersonaX chat language persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStore.profileLanguage = "ko";
    mockStore.personaRun = undefined;
    mockStore.scenarioRun = undefined;
  });

  it("keeps the chosen language on the created run and when reloading after a profile change", async () => {
    const app = buildApp();

    const started = await request(app)
      .post("/api/user-personas/persona-1/start-chat")
      .send({ language: "en" });

    expect(started.status).toBe(200);
    expect(mockStore.createPersonaRun).toHaveBeenCalledWith(expect.objectContaining({
      language: "en",
    }));
    expect(mockStore.personaRun.language).toBe("en");
    expect(started.body.language).toBe("en");

    mockStore.profileLanguage = "zh";

    const loaded = await request(app).get("/api/conversations/persona-run-1");

    expect(loaded.status).toBe(200);
    expect(loaded.body.language).toBe("en");
  });
});
