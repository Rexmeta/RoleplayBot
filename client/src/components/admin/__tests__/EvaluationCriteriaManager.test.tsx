// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EvaluationCriteriaManager } from "../EvaluationCriteriaManager";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  toast: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: "admin" } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/lib/localeUtils", () => ({ useDefaultSourceLocale: () => "ko" }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "ko" } }),
}));
vi.mock("@/lib/queryClient", () => ({
  apiRequest: mocks.api,
  queryClient: { invalidateQueries: mocks.invalidate },
}));

const criteriaSet = {
  id: "criteria-a",
  name: "고객 응대 기준",
  description: "고객 응대 평가 기준",
  isDefault: false,
  isActive: true,
  categoryId: null,
  status: "draft",
  createdAt: "2025-01-01T00:00:00Z",
  updatedAt: "2025-01-01T00:00:00Z",
};
const dimension = {
  id: "dimension-a",
  criteriaSetId: "criteria-a",
  key: "clarity",
  name: "명확성",
  description: "핵심을 정확하게 전달합니다.",
  weight: 100,
  dimensionType: "standard" as const,
  minScore: 1,
  maxScore: 10,
  icon: "Star",
  color: "#6366f1",
  displayOrder: 0,
  scoringRubric: [],
  evaluationPrompt: "",
  isActive: true,
};

function response(data: unknown) {
  return { json: async () => data };
}

function setup() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        queryFn: async () => [],
      },
    },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <EvaluationCriteriaManager />
    </QueryClientProvider>,
  );
  return { ...view, user: userEvent.setup() };
}

beforeEach(() => {
  mocks.api.mockReset().mockImplementation(async (method: string, url: string) => {
    if (method === "GET" && url === "/api/admin/operators") return response([]);
    if (method === "GET" && url === "/api/admin/evaluation-criteria/templates") return response([]);
    if (method === "GET" && url.endsWith("/quality-score")) return response({ score: 90 });
    if (method === "GET" && url.endsWith("/translations")) return response([]);
    if (method === "GET" && url.endsWith("/versions")) return response([]);
    return response([]);
  });
  mocks.toast.mockReset();
  mocks.invalidate.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/admin/evaluation-criteria/criteria-a?")) {
      return response({ ...criteriaSet, dimensions: [dimension] });
    }
    if (url.startsWith("/api/admin/evaluation-criteria?")) return response([criteriaSet]);
    return response([]);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("EvaluationCriteriaManager", () => {
  it("opens a dedicated criteria workspace and navigates the dimension editor sections", async () => {
    const { user } = setup();

    await user.click(await screen.findByRole("button", { name: "기준 열기 및 편집" }));
    expect(await screen.findByTestId("criteria-management-page")).toBeTruthy();
    expect(await screen.findByRole("button", { name: /명확성 평가 차원 편집/ })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /명확성 평가 차원 편집/ }));
    expect(await screen.findByTestId("evaluation-dimension-editor")).toBeTruthy();
    await user.click(screen.getAllByRole("button", { name: /점수와 가중치/ })[0]);
    expect(screen.getByRole("heading", { name: "점수와 가중치" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "편집 닫기" }));
    await user.click(screen.getByRole("button", { name: "목록" }));
    expect(screen.queryByTestId("criteria-management-page")).toBeNull();
    expect(screen.getByRole("button", { name: "기준 열기 및 편집" })).toBeTruthy();
  });
});
