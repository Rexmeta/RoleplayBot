// @vitest-environment happy-dom
import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { EnterpriseDirectory } from "@/components/admin/EnterpriseDirectory";
import { authFetchRaw } from "@/lib/authFetch";
vi.mock("@/lib/authFetch", () => ({ authFetchRaw: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EnterpriseDirectory userId="operator" />
    </QueryClientProvider>,
  );
}
it("only requests the roster after opening and sends personnel filters without an org override", async () => {
  vi.mocked(authFetchRaw).mockImplementation(async (path) =>
    Response.json(
      path.endsWith("status")
        ? { enabled: true }
        : {
            total: 32,
            people: [{ id: "u", name: "테스트 직원", title: "대리" }],
          },
    ),
  );
  mount();
  const open = await screen.findByText("기업 교육 대상자 조회");
  expect(authFetchRaw).toHaveBeenCalledOnce();
  fireEvent.click(open);
  await screen.findByText("테스트 직원");
  fireEvent.change(screen.getByLabelText("부서"), {
    target: { value: "영업" },
  });
  fireEvent.click(screen.getByText("검색"));
  await waitFor(() => expect(authFetchRaw).toHaveBeenCalledTimes(3));
  const params = new URL(
    vi.mocked(authFetchRaw).mock.calls[2][0],
    "https://example.org",
  ).searchParams;
  expect(params.get("department")).toBe("영업");
  expect(params.has("org")).toBe(false);
  await screen.findByText("다음");
  fireEvent.click(screen.getByText("다음"));
  await waitFor(() =>
    expect(vi.mocked(authFetchRaw).mock.calls.at(-1)?.[0]).toContain("page=2"),
  );
});
it("does not display directory information on access denial", async () => {
  vi.mocked(authFetchRaw)
    .mockResolvedValueOnce(Response.json({ enabled: true }))
    .mockResolvedValueOnce(new Response("private", { status: 403 }));
  mount();
  fireEvent.click(await screen.findByText("기업 교육 대상자 조회"));
  await screen.findByText("조회 가능한 조직이 없습니다.");
  expect(screen.queryByText("private")).toBeNull();
});
