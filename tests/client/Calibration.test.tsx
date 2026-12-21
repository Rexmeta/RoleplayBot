// @vitest-environment happy-dom
import { it, afterEach, expect, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { Calibration } from "@/components/admin/Calibration";
import { authFetchRaw } from "@/lib/authFetch";
vi.mock("@/lib/authFetch", () => ({ authFetchRaw: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("requires a learner turn and valid score before showing the AI comparison", async () => {
  let submitted = false;
  vi.mocked(authFetchRaw).mockImplementation(async (url, opts) => {
    if (url.endsWith("/rate")) {
      submitted = true;
      return new Response("", { status: 201 });
    }
    return Response.json(
      url.endsWith("/r")
        ? {
            id: "r",
            revision: "current",
            title: "면담",
            dims: [{ key: "ask", name: "질문", minScore: 1, maxScore: 5 }],
            turns: [
              { sender: "ai", message: "시간이 부족합니다" },
              { sender: "user", message: "원인이 무엇인가요?" },
            ],
            comparison: submitted
              ? {
                  mine: [{ score: 3, turn: 1 }],
                  model: "judge-v1",
                  ai: [4],
                  humanCount: 1,
                  humanMeans: [3],
                  repeatScores: [],
                  remaining: 0,
                  aiEvidence: [1],
                }
              : null,
          }
        : {
            excluded: 0,
            items: [{ id: "r", title: "면담", submitted }],
            metrics: [],
          },
    );
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Calibration reviewer="a" />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText("채점 사례"), {
    target: { value: "r" },
  });
  const button = (await screen.findByText("채점 제출")) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(screen.queryByText(/judge-v1/)).toBeNull();
  fireEvent.change(screen.getByLabelText("질문 점수"), {
    target: { value: "3" },
  });
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("질문 근거"), {
    target: { value: "1" },
  });
  fireEvent.click(button);
  await screen.findByText(/judge-v1/);
  expect(screen.getByText("AI 근거 2번")).toBeTruthy();
  expect(
    JSON.parse(
      String(
        vi
          .mocked(authFetchRaw)
          .mock.calls.find(([url]) => url.endsWith("/rate"))?.[1]?.body,
      ),
    ),
  ).toEqual({
    revision: "current",
    ratings: [{ key: "ask", score: 3, turn: 1 }],
  });
});
