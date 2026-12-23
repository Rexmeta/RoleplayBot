// @vitest-environment happy-dom
import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import CompetencyStudio from "@/pages/CompetencyStudio";
import { authFetchRaw } from "@/lib/authFetch";
import { headers } from "@shared/competency";
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "a" } }) }));
vi.mock("@/lib/authFetch", () => ({ authFetchRaw: vi.fn() }));
const choice = { scenario: "s", title: "면담", key: "a", label: "피드백" };
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CompetencyStudio />
    </QueryClientProvider>,
  );
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("maps pasted targets to a draft without sending owner or org", async () => {
  const data = { choices: [choice], revisions: [], canPublish: false };
  vi.mocked(authFetchRaw).mockImplementation(async (path) =>
    Response.json(path.endsWith("/drafts") ? { id: "new" } : data),
  );
  mount();
  const paste = await screen.findByLabelText("표 붙여넣기");
  fireEvent.change(paste, {
    target: {
      value:
        headers.join("\t") +
        "\ns\t영업\t팀장\t성과관리\ta\t질문\t질문하기\t무슨 문제인가요?\t80\t40\t원인 탐색",
    },
  });
  fireEvent.click(screen.getByText("표 적용"));
  await screen.findByText(/1개 항목을 가져왔습니다/);
  fireEvent.click(screen.getByText("초안 저장"));
  await waitFor(() => expect(authFetchRaw).toHaveBeenCalledTimes(3));
  const body = JSON.parse(
    String(vi.mocked(authFetchRaw).mock.calls[1][1]?.body),
  );
  expect(body.rows[0]).toMatchObject({
    job: "영업",
    grade: "팀장",
    target: 80,
    weight: 40,
  });
  expect(Object.keys(body).sort()).toEqual(["base", "rows", "title"]);
});
it("prevents authors from approving their own draft", async () => {
  vi.mocked(authFetchRaw).mockResolvedValue(
    Response.json({
      choices: [choice],
      canPublish: true,
      revisions: [
        {
          id: "d",
          version: 1,
          title: "검토본",
          base: 0,
          mine: true,
          rows: [],
          publishedAt: null,
        },
      ],
    }),
  );
  mount();
  await screen.findByText("작성자와 다른 조직 관리자가 승인합니다.");
  expect(screen.queryByText("승인 및 게시")).toBeNull();
});
