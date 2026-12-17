// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DevelopmentPlan } from "@/components/coach/DevelopmentPlan";
import { authFetchRaw } from "@/lib/authFetch";
vi.mock("@/lib/authFetch", () => ({ authFetchRaw: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <DevelopmentPlan owner="learner" />
    </QueryClientProvider>,
  );
}
it("does not retrieve future prompts", async () => {
  vi.mocked(authFetchRaw).mockResolvedValueOnce(
    Response.json([
      {
        id: "a",
        kind: "transfer",
        dueAt: "2027-01-02T01:00:00Z",
        state: "scheduled",
      },
    ]),
  );
  mount();
  const btn = await screen.findByRole("button", { name: "예정" });
  expect((btn as HTMLButtonElement).disabled).toBe(true);
  expect(authFetchRaw).toHaveBeenCalledTimes(1);
});
it("submits one independent answer and displays verified feedback", async () => {
  let answer = "";
  const result = {
    status: "met",
    quote: "어떤 영향",
    feedback: "상대방의 상황을 확인했습니다.",
  };
  vi.mocked(authFetchRaw).mockImplementation(async (path, options) => {
    const task = {
      id: "a",
      kind: "transfer",
      state: answer ? "complete" : "ready",
      dueAt: "2026-12-24T00:00:00Z",
    };
    if (options?.method === "POST") {
      answer = JSON.parse(String(options.body)).answer;
      return Response.json(result);
    }
    return Response.json(
      path.endsWith("/a")
        ? {
            ...task,
            cue: "일정이 밀렸어요.",
            answer: answer || undefined,
            result: answer ? result : undefined,
          }
        : [task],
    );
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "시작하기" }));
  const input = await screen.findByRole("textbox");
  expect(screen.queryByText(/힌트/)).toBeNull();
  fireEvent.change(input, { target: { value: "어떤 영향이 있었나요?" } });
  fireEvent.click(screen.getByRole("button", { name: "답변 제출" }));
  await waitFor(() => expect(screen.getByText("목표 행동 확인")).toBeTruthy());
  expect(answer).toBe("어떤 영향이 있었나요?");
  expect(screen.queryByRole("textbox")).toBeNull();
});
