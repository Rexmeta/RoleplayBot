// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ScenarioOverrideManager } from "../ScenarioOverrideManager";

const mocks = vi.hoisted(() => ({ role: "admin" as "admin" | "operator", api: vi.fn(), toast: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: mocks.role } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: mocks.api }));

const options = {
  organizations: [
    { id: "org-a", name: "조직 A", companyId: "co-a", isActive: true, company: { id: "co-a", name: "회사 A", isActive: true } },
    { id: "org-b", name: "조직 B", companyId: "co-b", isActive: true, company: { id: "co-b", name: "회사 B", isActive: true } },
  ],
  scenarios: [{ id: "scene-a", title: "대화 시나리오", organizationId: null, categoryId: "category-a" }],
};
const original = {
  terminology: { 고객: "고객님" },
  policyConstraints: ["약속한 일정 안내"],
  forbiddenPhrases: ["그건 안 됩니다"],
  evaluationWeights: { clarity: 2 },
  customIncidents: ["납기 변경 상황"],
};
let stored: any = { id: "record-a", organizationId: "org-a", scenarioId: "scene-a", override: original, updatedAt: "2025-01-01T00:00:00Z" };
let calls: { method: string; url: string; body?: any }[];

function jsonResponse(value: unknown) {
  return { json: async () => value };
}
function setup(role: "admin" | "operator" = "admin") {
  mocks.role = role;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0, queryFn: async () => options }, mutations: { retry: false } } });
  const view = render(<QueryClientProvider client={queryClient}><ScenarioOverrideManager /></QueryClientProvider>);
  return { ...view, queryClient, user: userEvent.setup() };
}
async function selectAt(user: ReturnType<typeof userEvent.setup>, index: number, label: string) {
  await user.click((await screen.findAllByRole("combobox"))[index]);
  await user.click(await screen.findByRole("option", { name: label }));
}
async function chooseTarget(user: ReturnType<typeof userEvent.setup>, org = "회사 A / 조직 A", scenario = "대화 시나리오") {
  await selectAt(user, 2, org);
  await selectAt(user, 3, scenario);
}

beforeEach(() => {
  stored = { id: "record-a", organizationId: "org-a", scenarioId: "scene-a", override: structuredClone(original), updatedAt: "2025-01-01T00:00:00.000Z" };
  calls = [];
  mocks.toast.mockReset();
  mocks.api.mockReset().mockImplementation(async (method: string, url: string, body?: any) => {
    calls.push({ method, url, body });
    if (url.split("?")[0].endsWith("/scenario-overrides/options")) return jsonResponse(options);
    if (method === "GET" && url.split("?")[0].endsWith("/rubric")) return jsonResponse({
      id: "selected-rubric", name: "시나리오 전용 루브릭", version: 3,
      dimensions: [{ key: "clarity", name: "명확성", baseWeight: 2, weight: 2, normalizedPercent: 100 }],
    });
    if (method === "GET" && url.includes("/scenario-overrides/org-")) return jsonResponse(stored?.organizationId === url.split("/").at(-2) && stored?.scenarioId === url.split("/").at(-1) ? stored : null);
    if (method === "POST" && url.split("?")[0].endsWith("/preview")) {
      return jsonResponse({
        base: {}, override: body, effective: body, errors: [], organizationActive: true,
        dimensions: [{ key: "clarity", name: "명확성", baseWeight: 2, weight: body.evaluationWeights?.clarity ?? 2, normalizedPercent: 100 }],
      });
    }
    if (method === "PUT") {
      const { expectedUpdatedAt, expectedOverrideId, ...override } = body;
      if (expectedUpdatedAt !== (stored?.updatedAt ?? null) || expectedOverrideId !== (stored?.id ?? null)) throw new Error('409: {"code":"OVERRIDE_CONFLICT"}');
      stored = { id: "record-a", organizationId: "org-a", scenarioId: "scene-a", override, updatedAt: "2025-01-02T00:00:00.000Z" };
      return jsonResponse(stored);
    }
    if (method === "DELETE") {
      if (body.expectedUpdatedAt !== (stored?.updatedAt ?? null) || body.expectedOverrideId !== (stored?.id ?? null)) throw new Error('409: {"code":"OVERRIDE_CONFLICT"}');
      stored = null; return jsonResponse({ ok: true });
    }
    if (method === "GET") return jsonResponse([]);
    return jsonResponse({});
  });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(options), { status: 200, headers: { "Content-Type": "application/json" } })));
  vi.stubGlobal("confirm", vi.fn(() => true));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("ScenarioOverrideManager", () => {
  it("hydrates the complete record and preserves untouched fields on a partial edit", async () => {
    const { user } = setup();
    await chooseTarget(user);
    expect(await screen.findByText("약속한 일정 안내")).toBeTruthy();
    await user.type(screen.getByLabelText("원래 용어"), "납기");
    await user.type(screen.getByLabelText("조직 용어 지침"), "예정일");
    await user.click(screen.getAllByRole("button", { name: "추가 / 교체" })[0]);
    await waitFor(() => expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(false));
    await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    await waitFor(() => expect(calls.some(call => call.method === "PUT")).toBe(true));
    const payload = calls.find(call => call.method === "PUT")!.body;
    expect(payload.terminology).toEqual({ 고객: "고객님", 납기: "예정일" });
    expect(payload.policyConstraints).toEqual(original.policyConstraints);
    expect(payload.forbiddenPhrases).toEqual(original.forbiddenPhrases);
    expect(payload.evaluationWeights).toEqual(original.evaluationWeights);
    expect(payload.customIncidents).toEqual(original.customIncidents);
    expect(payload.expectedUpdatedAt).toBe("2025-01-01T00:00:00.000Z");
    expect(payload.expectedOverrideId).toBe("record-a");
  });

  it("removing the last value does not resurrect the fetched value", async () => {
    const { user } = setup();
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");
    await user.click(screen.getByRole("button", { name: "정책 제약 항목 삭제" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(false));
    await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    await waitFor(() => expect(calls.some(call => call.method === "PUT")).toBe(true));
    expect(calls.find(call => call.method === "PUT")!.body.policyConstraints).toEqual([]);
    expect(calls.find(call => call.method === "PUT")!.body.terminology).toEqual(original.terminology);
  });

  it("blocks an empty new save and keeps unadded inputs in the dirty guard", async () => {
    stored = null;
    const { user } = setup();
    await chooseTarget(user);
    const save = await screen.findByRole("button", { name: "새 Override 저장" });
    expect(save.hasAttribute("disabled")).toBe(true);
    await user.type(screen.getByLabelText("원래 용어"), "새 용어");
    expect(save.hasAttribute("disabled")).toBe(true);
    vi.mocked(window.confirm).mockReturnValue(false);
    await selectAt(user, 2, "회사 B / 조직 B");
    expect(window.confirm).toHaveBeenCalled();
    expect(screen.getAllByRole("combobox")[2].textContent).toContain("조직 A");
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(calls.some(call => call.method === "PUT")).toBe(false);
  });

  it("rejects an old pair preview while the newly selected pair is waiting for its own result", async () => {
    stored = null;
    let finishA: ((value: any) => void) | undefined;
    let finishB: ((value: any) => void) | undefined;
    let finishRubricB: ((value: any) => void) | undefined;
    const { user } = setup();
    mocks.api.mockImplementation(async (method: string, url: string, body?: any) => {
      calls.push({ method, url, body });
      if (method === "GET" && url.split("?")[0].endsWith("/rubric")) {
        if (url.includes("/org-b/")) return new Promise(resolve => { finishRubricB = resolve; });
        return jsonResponse({ id: "a", name: "A rubric", dimensions: [{ key: "clarity", name: "명확성" }] });
      }
      if (method === "GET" && url.includes("/scenario-overrides/org-")) return jsonResponse(null);
      if (method === "POST" && url.includes("/org-a/")) return new Promise(resolve => { finishA = resolve; });
      if (method === "POST" && url.includes("/org-b/")) return new Promise(resolve => { finishB = resolve; });
      return jsonResponse([]);
    });
    await chooseTarget(user);
    await waitFor(() => expect(finishA).toBeDefined(), { timeout: 2000 });
    await selectAt(user, 2, "회사 B / 조직 B");
    await waitFor(() => expect(finishB).toBeDefined(), { timeout: 2000 });
    finishA!(jsonResponse({ base: {}, override: {}, effective: {}, errors: [], organizationActive: true, dimensions: [{ key: "clarity", name: "명확성", baseWeight: 1, weight: 1, normalizedPercent: 100 }] }));
    await waitFor(() => expect(screen.getAllByRole("combobox")[5].hasAttribute("disabled")).toBe(true));
    finishB!(jsonResponse({ base: {}, override: {}, effective: {}, errors: [], organizationActive: true, dimensions: [{ key: "empathy", name: "공감", baseWeight: 1, weight: 1, normalizedPercent: 100 }] }));
    await waitFor(() => expect(finishRubricB).toBeDefined());
    finishRubricB!(jsonResponse({ id: "b", name: "B rubric", dimensions: [{ key: "empathy", name: "공감" }] }));
    await waitFor(() => expect(screen.getAllByRole("combobox")[5].hasAttribute("disabled")).toBe(false));
    await user.click((await screen.findAllByRole("combobox"))[5]);
    expect(await screen.findByRole("option", { name: "공감" })).toBeTruthy();
  });

  it("uses organization and scenario filters together and refreshes prefix queries after save", async () => {
    const { user, queryClient } = setup();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    await selectAt(user, 0, "회사 A / 조직 A");
    await selectAt(user, 1, "대화 시나리오");
    await waitFor(() => expect(calls.some(call => call.method === "GET" && call.url.includes("organizationId=org-a") && call.url.includes("scenarioId=scene-a"))).toBe(true));
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");
    await user.click(screen.getByRole("button", { name: "정책 제약 항목 삭제" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(false));
    await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ["/api/admin/scenario-overrides"] })));
  });

  it("renders operator mode read-only and reports detail load failures with retry", async () => {
    const { user } = setup("operator");
    await chooseTarget(user);
    const termInput = await screen.findByLabelText("원래 용어");
    expect((termInput as HTMLInputElement).disabled).toBe(true);
    const applyExample = await screen.findByRole("button", { name: "B2B 납기 지연 응대 내용 미리보기" });
    expect(applyExample.hasAttribute("disabled")).toBe(true);
    await user.click(applyExample);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    cleanup();
    mocks.api.mockImplementation(async (method: string, url: string) => {
      if (method === "GET" && url.includes("/scenario-overrides/org-")) throw new Error("접근 권한이 없습니다.");
      if (url.includes("/scenario-overrides/options")) return jsonResponse(options);
      return jsonResponse([]);
    });
    const retryView = setup();
    await chooseTarget(retryView.user);
    expect(await screen.findByText(/설정 조회에 실패했습니다/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "다시 시도" })).toBeTruthy();
  });

  it("keeps the original version across background refetch and preserves a conflicting save draft until explicit review", async () => {
    const { user, queryClient } = setup();
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");
    await user.click(screen.getByRole("button", { name: "정책 제약 항목 삭제" }));
    stored = { ...stored, override: { policyConstraints: ["관리자 A의 변경"] }, updatedAt: "2025-01-03T00:00:00.000Z" };
    await queryClient.invalidateQueries({ queryKey: ["/api/admin/scenario-overrides", "org-a", "scene-a"] });
    await waitFor(() => expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(false));
    await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    expect(await screen.findByText("최신 저장 설정")).toBeTruthy();
    expect(calls.find(c => c.method === "PUT")?.body.expectedUpdatedAt).toBe("2025-01-01T00:00:00.000Z");
    expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("그건 안 됩니다")).toBeTruthy();
    await user.type(screen.getByLabelText("원래 용어"), "추가 전 입력");
    await user.click(screen.getByRole("button", { name: "최신 설정 다시 조회" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "최신 설정 확인 · 내 초안 유지" }).hasAttribute("disabled")).toBe(false));
    expect((screen.getByLabelText("원래 용어") as HTMLInputElement).value).toBe("추가 전 입력");
    await user.click(screen.getByRole("button", { name: "최신 설정 확인 · 내 초안 유지" }));
    await user.clear(screen.getByLabelText("원래 용어"));
    await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    await waitFor(() => expect(calls.filter(c => c.method === "PUT")).toHaveLength(2));
    expect(calls.filter(c => c.method === "PUT")[1].body.expectedUpdatedAt).toBe("2025-01-03T00:00:00.000Z");
    expect(stored.override.policyConstraints).toEqual([]);
  });

  it("blocks a stale delete and keeps unadded inputs until the user confirms discarding the draft", async () => {
    const { user } = setup();
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");
    await user.type(screen.getByLabelText("원래 용어"), "보존할 입력");
    stored = { ...stored, override: { policyConstraints: ["최신 정책"] }, updatedAt: "2025-01-03T00:00:00.000Z" };
    await user.click(screen.getByRole("button", { name: "Override 삭제" }));
    await screen.findByText("최신 저장 설정");
    expect(stored.override.policyConstraints).toEqual(["최신 정책"]);
    expect((screen.getByLabelText("원래 용어") as HTMLInputElement).value).toBe("보존할 입력");
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await user.click(screen.getByRole("button", { name: "초안 버리고 최신 설정 사용" }));
    expect((screen.getByLabelText("원래 용어") as HTMLInputElement).value).toBe("보존할 입력");
    await user.click(screen.getByRole("button", { name: "초안 버리고 최신 설정 사용" }));
    expect(await screen.findByText("최신 정책")).toBeTruthy();
    expect((screen.getByLabelText("원래 용어") as HTMLInputElement).value).toBe("");
    await user.click(screen.getByRole("button", { name: "Override 삭제" }));
    await waitFor(() => expect(stored).toBeNull());
  });

  it("preserves a draft when another editor deletes the record and lets the user explicitly recreate it", async () => {
    const { user } = setup();
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");
    await user.click(screen.getByRole("button", { name: "정책 제약 항목 삭제" }));
    stored = null;
    await waitFor(() => expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(false));
    await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    expect(await screen.findByText("현재 저장된 설정이 없습니다.")).toBeTruthy();
    expect(screen.getByText("그건 안 됩니다")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "최신 설정 확인 · 내 초안 유지" }));
    await user.click(screen.getByRole("button", { name: "새 Override 저장" }));
    await waitFor(() => expect(calls.filter(c => c.method === "PUT")).toHaveLength(2));
    expect(calls.filter(c => c.method === "PUT")[1].body.expectedUpdatedAt).toBeNull();
    expect(calls.filter(c => c.method === "PUT")[1].body.expectedOverrideId).toBeNull();
  });

  it("keeps writes blocked if conflict reload fails and preserves the draft when reload is retried", async () => {
    const { user } = setup();
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");
    await user.click(screen.getByRole("button", { name: "정책 제약 항목 삭제" }));
    const implementation = mocks.api.getMockImplementation()!;
    let failRead = true;
    stored = { ...stored, updatedAt: "2025-01-03T00:00:00.000Z" };
    mocks.api.mockImplementation(async (method: string, url: string, body?: any) => {
      if (failRead && method === "GET" && url.split("?")[0].endsWith("/org-a/scene-a")) throw new Error("offline");
      return implementation(method, url, body);
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(false));
    await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "최신 설정 조회 실패" })));
    expect(screen.getByRole("button", { name: "최신 설정 확인 · 내 초안 유지" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "초안 버리고 최신 설정 사용" }).hasAttribute("disabled")).toBe(true);
    failRead = false;
    await user.click(screen.getByRole("button", { name: "최신 설정 다시 조회" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "최신 설정 확인 · 내 초안 유지" }).hasAttribute("disabled")).toBe(false));
    expect(screen.queryByText("약속한 일정 안내")).toBeNull();
    expect(screen.getByText("그건 안 됩니다")).toBeTruthy();
  });

  it("uses null for a new override and preserves its draft if another editor creates it first", async () => {
    stored = null;
    const { user } = setup();
    await chooseTarget(user);
    await user.type(await screen.findByLabelText("원래 용어"), "내 용어");
    await user.type(screen.getByLabelText("조직 용어 지침"), "내 지침");
    await user.click(screen.getAllByRole("button", { name: "추가 / 교체" })[0]);
    stored = { id: "other", organizationId: "org-a", scenarioId: "scene-a", override: { policyConstraints: ["먼저 저장한 설정"] }, updatedAt: "2025-01-03T00:00:00.000Z" };
    await waitFor(() => expect(screen.getByRole("button", { name: "새 Override 저장" }).hasAttribute("disabled")).toBe(false));
    await user.click(screen.getByRole("button", { name: "새 Override 저장" }));
    await screen.findByText("최신 저장 설정");
    expect(calls.find(c => c.method === "PUT")?.body.expectedUpdatedAt).toBeNull();
    expect(calls.find(c => c.method === "PUT")?.body.expectedOverrideId).toBeNull();
    expect(screen.getByRole("button", { name: "내 용어 지침 삭제" })).toBeTruthy();
    expect(stored.override.policyConstraints).toEqual(["먼저 저장한 설정"]);
  });

  it.each(["save", "delete"])("rejects a stale %s when a replacement has the exact same timestamp", async action => {
    const { user } = setup();
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");
    await user.click(screen.getByRole("button", { name: "정책 제약 항목 삭제" }));
    stored = { ...stored, id: "replacement-id", override: { policyConstraints: ["재생성된 설정"] } };
    if (action === "save") {
      await waitFor(() => expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(false));
      await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    } else {
      await user.click(screen.getByRole("button", { name: "Override 삭제" }));
    }
    await screen.findByText("최신 저장 설정");
    expect(stored.override.policyConstraints).toEqual(["재생성된 설정"]);
    const write = calls.find(c => c.method === (action === "save" ? "PUT" : "DELETE"))!;
    expect(write.body.expectedUpdatedAt).toBe(stored.updatedAt);
    expect(write.body.expectedOverrideId).toBe("record-a");
    await user.click(screen.getByRole("button", { name: "최신 설정 확인 · 내 초안 유지" }));
    if (action === "save") {
      await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    } else {
      await user.click(screen.getByRole("button", { name: "Override 삭제" }));
    }
    await waitFor(() => expect(calls.filter(c => c.method === write.method)).toHaveLength(2));
    expect(calls.filter(c => c.method === write.method)[1].body.expectedOverrideId).toBe("replacement-id");
  });

  it("displays the collapsible beginner guide and toggles its visibility", async () => {
    const { user } = setup();
    const toggle = await screen.findByTestId("override-guide-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("조직 Override란?")).toBeTruthy();
    expect(screen.getByText("4단계 설정 순서")).toBeTruthy();
    expect(screen.getByText(/실제 설정 종합 예시/)).toBeTruthy();
    expect(screen.getByText("핵심 주의사항")).toBeTruthy();
    expect(screen.getAllByText(/새로 시작하는 실행부터/).length).toBeGreaterThanOrEqual(1);

    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("조직 Override란?")).toBeNull();

    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("조직 Override란?")).toBeTruthy();
  });

  it("shows beginner-friendly empty state, field examples, weight calculation example, and preview guidance", async () => {
    const { user } = setup();
    expect(await screen.findByText("아직 등록된 조직 Override가 없습니다.")).toBeTruthy();
    expect(screen.getByText(/아래 ‘대상 선택’에서 회사\/조직과 시나리오를 고른 뒤/)).toBeTruthy();

    await chooseTarget(user);
    expect(await screen.findByPlaceholderText("원래 용어 (예: 고객, 제품)")).toBeTruthy();
    expect(screen.getByPlaceholderText("조직 권장 용어 (예: 고객사 담당자, 솔루션)")).toBeTruthy();
    expect(screen.getByPlaceholderText("예: 원래 규정이 그렇습니다")).toBeTruthy();
    expect(screen.getByPlaceholderText("예: 4 (0~10)")).toBeTruthy();
    expect(screen.getByText(/계산 예시: 평가 항목 3개의 상대값이 명확성 2, 공감 4, 실행 계획 4라면/)).toBeTruthy();
    expect(await screen.findByText("시나리오에 기본으로 설정된 값")).toBeTruthy();
    expect(screen.getByText("이 조직에 추가로 입력한 초안")).toBeTruthy();
    expect(screen.getByText("기본값과 조직 설정이 합쳐진 실제 적용 결과")).toBeTruthy();
  });

  it("compares an example with the empty draft before applying it", async () => {
    stored = null;
    const { user } = setup();
    await chooseTarget(user);
    const previewButtons = await screen.findAllByRole("button", { name: /내용 미리보기$/ });
    await user.click(previewButtons[0]);

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("region", { name: "현재 초안" })).toBeTruthy();
    expect(within(dialog).getByText("현재 초안")).toBeTruthy();
    expect(within(dialog).getByText("선택한 템플릿")).toBeTruthy();
    expect(within(dialog).getByText("적용 시 달라지는 항목")).toBeTruthy();
    expect(within(dialog).getAllByText("추가").length).toBeGreaterThan(0);
    expect(within(dialog).queryAllByText("제거")).toHaveLength(0);
    expect(within(dialog).getByText(/B2B 납기 지연 응대.*적용하면 현재 초안을 템플릿 값으로 교체합니다/)).toBeTruthy();
    expect(within(dialog).getAllByText("확인되지 않은 출고일이나 보상 금액을 약속하지 않는다. 담당 팀에 확인한 뒤 회신 시점과 함께 안내한다.").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "고객 지침 삭제" })).toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "고객 지침 삭제" })).toBeNull();

    await user.click(await screen.findByRole("button", { name: "B2B 납기 지연 응대 내용 미리보기" }));
    const confirmDialog = await screen.findByRole("alertdialog");
    await user.click(within(confirmDialog).getByRole("button", { name: "템플릿 적용" }));
    expect(await screen.findByRole("button", { name: "고객 지침 삭제" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "제품 지침 삭제" })).toBeTruthy();
    expect(screen.getByText("원래 규정이 그렇습니다")).toBeTruthy();
  });

  it.each([
    {
      title: "환불 문의 응대",
      terminologyKey: "환불 요청",
      terminologyValue: "환불 문의",
      policy: "구매 내역과 적용되는 환불 조건을 확인하기 전에는 환불 가능 여부나 금액을 확답하지 않는다.",
      forbidden: "무조건 환불됩니다",
      incident: "고객이 환불을 강하게 요구하면 먼저 불편에 공감하고 주문 정보와 구매 경로를 확인해 담당 절차를 안내한다.",
    },
    {
      title: "일정 변경 요청 응대",
      terminologyKey: "일정",
      terminologyValue: "미팅 일정",
      policy: "참석자와 담당 팀의 가능 시간을 확인하기 전에는 변경 일정을 확정하거나 약속하지 않는다.",
      forbidden: "무조건 가능합니다",
      incident: "고객이 촉박한 변경을 요청하면 가능한 대안을 확인할 회신 시점을 먼저 안내하고, 확정된 일정은 다시 서면으로 공유한다.",
    },
    {
      title: "제품 장애 문의 응대",
      terminologyKey: "제품",
      terminologyValue: "서비스",
      policy: "장애 원인이나 복구 예상 시간을 확인하기 전에는 추측하거나 복구 시점을 확답하지 않는다.",
      forbidden: "곧 복구됩니다",
      incident: "여러 사용자가 영향을 받는 경우 영향 범위와 발생 시각을 확인하고, 검증된 우회 방법 및 다음 상태 안내 시점을 공유한다.",
    },
  ])("selects and applies the $title example with its situation-specific guidance", async ({ title, terminologyKey, terminologyValue, policy, forbidden, incident }) => {
    const { user } = setup();
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");

    await user.click(screen.getByRole("combobox", { name: "업무 상황 템플릿" }));
    await user.click(await screen.findByRole("option", { name: title }));

    expect(screen.getByText("약속한 일정 안내")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "업무 상황 템플릿" }).textContent).toContain(title);
    await user.click(screen.getByRole("button", { name: `${title} 내용 미리보기` }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getAllByText(policy).length).toBeGreaterThan(0);
    expect(within(dialog).getByRole("region", { name: "현재 초안" }).textContent).toContain("약속한 일정 안내");
    expect(window.confirm).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "템플릿 적용" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.queryByText("약속한 일정 안내")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(false));
    await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    await waitFor(() => expect(calls.some(call => call.method === "PUT")).toBe(true));
    const applied = calls.find(call => call.method === "PUT")!.body;
    expect(applied.terminology[terminologyKey]).toBe(terminologyValue);
    expect(applied.policyConstraints).toContain(policy);
    expect(applied.forbiddenPhrases).toContain(forbidden);
    expect(applied.customIncidents).toContain(incident);
  });

  it("offers reviewable examples for customer inquiries, outages, and complaints", async () => {
    stored = null;
    const { user } = setup();
    await chooseTarget(user);
    const expected = [
      {
        title: "B2B 납기 지연 응대",
        term: "고객 → 고객사 담당자",
        policy: "확인되지 않은 출고일이나 보상 금액을 약속하지 않는다. 담당 팀에 확인한 뒤 회신 시점과 함께 안내한다.",
        forbidden: "원래 규정이 그렇습니다",
        incident: "상대방이 계약 해지를 언급하면 먼저 불편에 공감하고, 확인된 대안 일정과 다음 안내 시점을 제시한다.",
      },
      {
        title: "제품·서비스 문의 응대",
        term: "사용자 → 고객",
        policy: "현재 공개된 안내 자료나 확인된 제품 정보만 설명한다. 미확정 기능, 출시 일정, 가격은 확정된 사실처럼 답하지 않고 담당자 확인을 안내한다.",
        forbidden: "당연히 됩니다",
        incident: "문의 내용이 모호하면 사용 목적과 현재 겪는 문제를 먼저 한 가지씩 확인한 뒤 관련 안내만 제공한다.",
      },
      {
        title: "서비스 장애 안내",
        term: "장애 → 서비스 이용 문제",
        policy: "장애 원인, 영향 범위, 복구 완료 시각은 확인된 내용만 안내한다. 확인되지 않은 정보는 추측하지 않고 다음 공지 예정 시점을 알린다.",
        forbidden: "금방 해결됩니다",
        incident: "여러 고객에게 영향이 있는 것으로 보이면 개인 기기 설정 안내부터 반복하지 말고, 공지된 장애 상태와 공식 안내 경로를 먼저 공유한다.",
      },
      {
        title: "환불·불만 접수 응대",
        term: "환불 → 환불 검토",
        policy: "환불 가능 여부와 처리 기한은 적용 정책과 담당자 확인 후 안내한다. 접수만으로 승인이나 처리 완료를 약속하지 않는다.",
        forbidden: "환불은 절대 안 됩니다",
        incident: "고객이 화가 난 경우 먼저 불편을 인정하고 요청 사항을 요약해 확인한 뒤, 필요한 정보와 검토 후 회신 절차를 안내한다.",
      },
      {
        title: "환불 문의 응대",
        term: "환불 요청 → 환불 문의",
        policy: "구매 내역과 적용되는 환불 조건을 확인하기 전에는 환불 가능 여부나 금액을 확답하지 않는다.",
        forbidden: "무조건 환불됩니다",
        incident: "고객이 환불을 강하게 요구하면 먼저 불편에 공감하고 주문 정보와 구매 경로를 확인해 담당 절차를 안내한다.",
      },
      {
        title: "일정 변경 요청 응대",
        term: "일정 → 미팅 일정",
        policy: "참석자와 담당 팀의 가능 시간을 확인하기 전에는 변경 일정을 확정하거나 약속하지 않는다.",
        forbidden: "무조건 가능합니다",
        incident: "고객이 촉박한 변경을 요청하면 가능한 대안을 확인할 회신 시점을 먼저 안내하고, 확정된 일정은 다시 서면으로 공유한다.",
      },
      {
        title: "제품 장애 문의 응대",
        term: "제품 → 서비스",
        policy: "장애 원인이나 복구 예상 시간을 확인하기 전에는 추측하거나 복구 시점을 확답하지 않는다.",
        forbidden: "곧 복구됩니다",
        incident: "여러 사용자가 영향을 받는 경우 영향 범위와 발생 시각을 확인하고, 검증된 우회 방법 및 다음 상태 안내 시점을 공유한다.",
      },
    ];

    for (const template of expected) {
      await user.click(screen.getByRole("combobox", { name: "업무 상황 템플릿" }));
      await user.click(await screen.findByRole("option", { name: template.title }));
      await user.click(await screen.findByRole("button", { name: `${template.title} 내용 미리보기` }));
      const dialog = await screen.findByRole("alertdialog");
      expect(within(dialog).getByText(template.title, { exact: false })).toBeTruthy();
      expect(within(dialog).getByText((_, element) => element?.tagName === "LI" && element.textContent === template.term)).toBeTruthy();
      expect(within(dialog).getAllByText(template.policy).length).toBeGreaterThan(0);
      expect(within(dialog).getAllByText(template.forbidden).length).toBeGreaterThan(0);
      expect(within(dialog).getAllByText(template.incident).length).toBeGreaterThan(0);
      await user.click(within(dialog).getByRole("button", { name: "취소" }));
      expect(screen.queryByRole("alertdialog")).toBeNull();
    }
  });

  it("shows the complete example before replacing the draft and saves through the normal flow", async () => {
    const { user } = setup();
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");
    await user.type(screen.getByLabelText("원래 용어"), "아직 추가하지 않은 용어");
    await user.type(screen.getByPlaceholderText("예: 구체적인 보상 금액은 담당자 확인 후 회신하겠다고 안내한다."), "추가 전 정책");
    await user.click(await screen.findByRole("button", { name: "B2B 납기 지연 응대 내용 미리보기" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText((_, element) => element?.tagName === "LI" && element.textContent === "고객 → 고객사 담당자")).toBeTruthy();
    expect(within(dialog).getByText((_, element) => element?.tagName === "LI" && element.textContent === "제품 → 솔루션")).toBeTruthy();
    expect(within(dialog).getAllByText("정책 제약").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("확인되지 않은 출고일이나 보상 금액을 약속하지 않는다. 담당 팀에 확인한 뒤 회신 시점과 함께 안내한다.").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("금지 표현").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("원래 규정이 그렇습니다").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("저희 쪽 잘못은 아닙니다").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("추가 상황 지침").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("상대방이 계약 해지를 언급하면 먼저 불편에 공감하고, 확인된 대안 일정과 다음 안내 시점을 제시한다.").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("평가 가중치").length).toBeGreaterThan(0);
    expect(within(dialog).getByText("설정 없음")).toBeTruthy();
    expect(within(dialog).getByRole("region", { name: "현재 초안" })).toBeTruthy();
    expect(within(dialog).getByRole("region", { name: "선택한 템플릿" })).toBeTruthy();
    expect(within(dialog).getByText("적용 시 달라지는 항목")).toBeTruthy();
    expect(within(dialog).getAllByText("변경").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("제거").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("추가").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("고객 → 고객님").length).toBeGreaterThan(0);
    expect(within(dialog).getByText((_, element) => element?.textContent === "현재: 약속한 일정 안내")).toBeTruthy();
    expect(within(dialog).getByText(/함께 제거되는 추가 전 입력/)).toBeTruthy();
    expect(within(dialog).getByText("정책 제약: 추가 전 정책")).toBeTruthy();
    expect((screen.getByLabelText("원래 용어") as HTMLInputElement).value).toBe("아직 추가하지 않은 용어");
    expect(window.confirm).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "템플릿 적용" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getAllByText("확인되지 않은 출고일이나 보상 금액을 약속하지 않는다. 담당 팀에 확인한 뒤 회신 시점과 함께 안내한다.")).toHaveLength(2);
    expect(screen.queryByText("약속한 일정 안내")).toBeNull();
    expect(screen.getByRole("button", { name: "고객 지침 삭제" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "제품 지침 삭제" })).toBeTruthy();
    expect((screen.getByLabelText("원래 용어") as HTMLInputElement).value).toBe("");
    expect((screen.getByPlaceholderText("예: 구체적인 보상 금액은 담당자 확인 후 회신하겠다고 안내한다.") as HTMLInputElement).value).toBe("");
    await waitFor(() => expect(screen.getByRole("button", { name: "변경 사항 저장" }).hasAttribute("disabled")).toBe(false));

    await user.click(screen.getByRole("button", { name: "변경 사항 저장" }));
    await waitFor(() => expect(calls.some(call => call.method === "PUT")).toBe(true));
    expect(calls.find(call => call.method === "PUT")!.body).toMatchObject({
      terminology: { 고객: "고객사 담당자", 제품: "솔루션" },
      policyConstraints: ["확인되지 않은 출고일이나 보상 금액을 약속하지 않는다. 담당 팀에 확인한 뒤 회신 시점과 함께 안내한다."],
      forbiddenPhrases: ["원래 규정이 그렇습니다", "저희 쪽 잘못은 아닙니다"],
      customIncidents: ["상대방이 계약 해지를 언급하면 먼저 불편에 공감하고, 확인된 대안 일정과 다음 안내 시점을 제시한다."],
    });
  });

  it("keeps the current draft and staged input when template replacement is cancelled", async () => {
    const { user } = setup();
    await chooseTarget(user);
    await screen.findByText("약속한 일정 안내");
    await user.type(screen.getByLabelText("원래 용어"), "보존할 입력");
    const stagedPolicy = "추가 전 정책";
    const stagedIncident = "추가 전 상황";
    await user.type(screen.getByPlaceholderText("예: 구체적인 보상 금액은 담당자 확인 후 회신하겠다고 안내한다."), stagedPolicy);
    await user.type(screen.getByPlaceholderText("예: 상대방이 계약 해지를 언급하면 먼저 공감한 뒤 대안 일정을 제시한다."), stagedIncident);
    await selectAt(user, 5, "명확성");
    const stagedWeight = screen.getByPlaceholderText("예: 4 (0~10)");
    await user.type(stagedWeight, "6");

    await user.click(await screen.findByRole("button", { name: "B2B 납기 지연 응대 내용 미리보기" }));

    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByText("약속한 일정 안내")).toBeTruthy();
    expect(screen.getAllByText("확인되지 않은 출고일이나 보상 금액을 약속하지 않는다. 담당 팀에 확인한 뒤 회신 시점과 함께 안내한다.")).toHaveLength(1);
    expect((screen.getByLabelText("원래 용어") as HTMLInputElement).value).toBe("보존할 입력");
    expect((screen.getByPlaceholderText("예: 구체적인 보상 금액은 담당자 확인 후 회신하겠다고 안내한다.") as HTMLInputElement).value).toBe(stagedPolicy);
    expect((screen.getByPlaceholderText("예: 상대방이 계약 해지를 언급하면 먼저 공감한 뒤 대안 일정을 제시한다.") as HTMLInputElement).value).toBe(stagedIncident);
    expect((screen.getByPlaceholderText("예: 4 (0~10)") as HTMLInputElement).value).toBe("6");
    expect(screen.getAllByRole("combobox")[5].textContent).toContain("명확성");
    expect(calls.some(call => call.method === "PUT")).toBe(false);
  });
});
