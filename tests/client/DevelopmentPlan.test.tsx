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

it("compares the owner's answers after transfer and keeps a fresh draft local", async () => {
  const task = {
    id: "a",
    kind: "transfer",
    state: "complete",
    dueAt: "2026-12-24T00:00:00Z",
  };
  vi.mocked(authFetchRaw).mockImplementation(async (path) =>
    Response.json(
      path.endsWith("/a")
        ? {
            ...task,
            cue: "일정이 밀렸어요.",
            answer: "무엇이 영향을 줬나요?",
            result: {
              status: "met",
              quote: "무엇이",
              feedback: "확인했습니다.",
            },
            reflection: {
              name: "원인 탐색",
              goal: "영향을 질문하세요.",
              cue: "늦었습니다.",
              original: "시간을 관리하세요.",
              quote: "시간을 관리",
              rehearsal: "어떤 요청이 급했나요?",
              hinted: true,
            },
          }
        : [task],
    ),
  );
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "결과 보기" }));
  await screen.findByText("원인 탐색 · 내 답변 비교");
  expect(screen.getByText("시간을 관리").tagName).toBe("MARK");
  expect(screen.getByText("무엇이").tagName).toBe("MARK");
  expect(screen.getByText(/예시 사용/)).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "새 상황에 다시 답해 보기" }),
  );
  const draft = screen.getByRole("textbox") as HTMLTextAreaElement;
  fireEvent.change(draft, { target: { value: "업무량은 어땠나요?" } });
  expect(draft.value).toContain("업무량");
  fireEvent.click(screen.getByRole("button", { name: "연습 내용 지우기" }));
  expect(draft.value).toBe("");
  expect(authFetchRaw).toHaveBeenCalledTimes(2);
});
