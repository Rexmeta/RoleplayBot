// @vitest-environment happy-dom
import { it, vi, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { CoachGatewayUsage } from "@/components/admin/CoachGatewayUsage";
import { authFetchRaw } from "@/lib/authFetch";
vi.mock("@/lib/authFetch", () => ({ authFetchRaw: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CoachGatewayUsage userId="staff" />
    </QueryClientProvider>,
  );
}
it("counts failed and pending calls in the monthly limit and shows unpriced usage", async () => {
  const target = { model: "local", destination: "internal" };
  vi.mocked(authFetchRaw).mockResolvedValue(
    Response.json({
      mode: "internal-only",
      monthlyCalls: 3,
      replay: target,
      evaluation: target,
      rows: [
        {
          ...target,
          feature: "replay",
          calls: 3,
          pending: 1,
          failed: 1,
          masked: 2,
          tokens: "37",
          usd: "0.000031",
          unpriced: 2,
        },
      ],
    }),
  );
  mount();
  await screen.findByText(/3 \/ 3회.*한도 도달/);
  expect(screen.getByText("0.000031")).toBeTruthy();
  expect(screen.getByText("비용 미확인")).toBeTruthy();
  expect(authFetchRaw).toHaveBeenCalledWith("/api/coach/gateway/usage");
});
it("does not expose raw policy errors", async () => {
  vi.mocked(authFetchRaw).mockResolvedValue(
    new Response("private", { status: 403 }),
  );
  mount();
  await screen.findByRole("alert");
  expect(screen.queryByText("private")).toBeNull();
});
it("shows protected conversation and feedback routes separately", async () => {
  const chat = { model: "chat-v1", destination: "internal" };
  const judge = { model: "judge-v1", destination: "internal" };
  vi.mocked(authFetchRaw).mockResolvedValue(Response.json({
    mode: "internal-only", monthlyCalls: 10, conversation: chat, feedback: judge,
    replay: chat, evaluation: judge, rows: [],
  }));
  mount();
  await screen.findByText(/대화 내부 chat-v1 · 최종 평가 내부 judge-v1 · 실시간 음성 차단/);
});
