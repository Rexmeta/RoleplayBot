// @vitest-environment happy-dom
import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { ImpactPanel } from "@/components/admin/ImpactPanel";
import { authFetchRaw } from "@/lib/authFetch";
vi.mock("@/lib/authFetch", () => ({ authFetchRaw: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImpactPanel reviewer="r" />
    </QueryClientProvider>,
  );
}
it("shows aggregates only and changes the breakdown and course", async () => {
  const start = "2026-01-01",
    cell = {
      axis: "all",
      label: "조직 전체",
      key: "l",
      name: "경청",
      before: 40,
      after: 80,
      n: 5,
      improved: 100,
      target: 90,
      gap: 10,
      change: 40,
    };
  const choices = ["a", "b"].map((id) => ({ id, title: id, start }));
  vi.mocked(authFetchRaw)
    .mockResolvedValueOnce(
      Response.json({
        choices,
        report: {
          ...choices[0],
          end: start,
          minimum: 5,
          cells: [cell, { ...cell, axis: "department", label: "영업팀" }],
        },
      }),
    )
    .mockResolvedValueOnce(Response.json({ choices: [], report: null }));
  mount();
  await screen.findByText("조직 전체");
  fireEvent.click(screen.getByText("부서"));
  expect(screen.getByText("영업팀")).toBeTruthy();
  fireEvent.click(screen.getByText("직급"));
  expect(screen.getByText(/공개 가능한/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("교육 과정"), {
    target: { value: "b" },
  });
  await screen.findByText(/연결된 교육 과정이 없습니다/);
  expect(authFetchRaw).toHaveBeenLastCalledWith(
    "/api/analytics/hr/impact?program=b",
  );
});
it("does not render a disabled panel", async () => {
  vi.mocked(authFetchRaw).mockResolvedValueOnce(
    new Response(null, { status: 404 }),
  );
  mount();
  await waitFor(() => expect(authFetchRaw).toHaveBeenCalled());
  expect(screen.queryByText("교육 전후 역량 변화")).toBeNull();
});

it("labels LMS data without requiring a local course or exposing write controls", async () => {
  vi.mocked(authFetchRaw).mockResolvedValueOnce(
    Response.json({
      source: "lms",
      choices: [{ id: "a", title: "리더 면담" }],
      report: {
        id: "a",
        title: "리더 면담",
        start: "2027-01-10T00:00:00Z",
        end: "2027-01-10T09:00:00Z",
        beforeFrom: "2027-01-01T00:00:00Z",
        afterUntil: "2027-01-20T09:00:00Z",
        cells: [],
        minimum: 5,
        finance: null,
      },
    }),
  );
  mount();
  await screen.findByText(/LMS 이수 기록 기준/);
  expect(screen.getByRole("option").textContent).toBe("리더 면담");
  expect(screen.queryByRole("button", { name: /배정|등록|수료 처리/ })).toBeNull();
});
