// @vitest-environment happy-dom
import { afterEach, vi, expect, it } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PrivacyPanel } from "@/components/PrivacyPanel";
import { authFetchRaw } from "@/lib/authFetch";
vi.mock("@/lib/authFetch", () => ({ authFetchRaw: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function mount(admin = false) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PrivacyPanel userId="user" admin={admin} />
    </QueryClientProvider>,
  );
}
it("requests review of one run without sending an owner or organization", async () => {
  const record = {
    id: "r1",
    scenario_name: "성과면담",
    purpose: "learning",
    finished: "2026-01-01",
    expiry: "2026-05-01",
  };
  vi.mocked(authFetchRaw).mockImplementation(async () =>
    Response.json({ active: false, items: [record] }),
  );
  mount();
  fireEvent.click(await screen.findByText("내 대화 열람과 삭제 요청"));
  fireEvent.click(await screen.findByText("삭제 검토 요청"));
  await waitFor(() =>
    expect(authFetchRaw).toHaveBeenCalledWith(
      "/api/privacy/mine/r1/request",
      expect.objectContaining({ method: "POST", body: "{}" }),
    ),
  );
  expect(screen.getByText(/자동 파기 중지/)).toBeTruthy();
});
it("shows hold actions and distinguishes assessment retention", async () => {
  vi.mocked(authFetchRaw).mockImplementation(async () =>
    Response.json({
      active: true,
      learning: 30,
      assessment: 365,
      since: "2026-01-01",
      counts: [],
      receipts: [],
      queue: [
        {
          request_id: "id",
          purpose: "assessment",
          expiry: "2027-01-01",
          state: "pending",
        },
      ],
    }),
  );
  mount(true);
  fireEvent.click(await screen.findByText("보존 정책과 삭제 요청"));
  expect(screen.getByText(/평가 365일/)).toBeTruthy();
  fireEvent.click(screen.getByText("보류"));
  await waitFor(() =>
    expect(authFetchRaw).toHaveBeenCalledWith(
      "/api/privacy/admin/id",
      expect.objectContaining({
        body: JSON.stringify({ state: "held", from: "pending" }),
      }),
    ),
  );
});
