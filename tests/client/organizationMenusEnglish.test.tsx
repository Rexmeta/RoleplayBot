// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "@/lib/i18n";
import { OrganizationCategoryTree } from "@/components/admin/OrganizationCategoryTree";
import { ScenarioOverrideManager } from "@/components/admin/ScenarioOverrideManager";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: "admin" } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: api, queryClient: { invalidateQueries: vi.fn() } }));

const organization = { id: "o1", name: "Head office", baseName: "본부", baseDescription: null, companyId: "co1", isActive: true, company: { id: "co1", name: "Acme", code: "A" } };
const responses: Record<string, unknown> = {
  "/api/admin/organizations?lang=en": [organization],
  "/api/admin/categories?lang=en": [],
  "/api/admin/scenario-overrides/options?lang=en": { organizations: [], scenarios: [] },
};
const hangul = () => (document.body.innerHTML.match(/[^<>"]*[가-힣][^<>"]*/g) ?? []);

beforeEach(async () => { await i18n.changeLanguage("en"); });
afterEach(cleanup);

function renderWithClient(element: JSX.Element) {
  api.mockImplementation(async (_method: string, url: string) => ({ json: async () => responses[url] ?? [] }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async () => [] } } });
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

it("shows the organization tree and its editor in English, keeping the original name editable", async () => {
  renderWithClient(<OrganizationCategoryTree />);
  await screen.findByText("Head office");
  expect(hangul()).toEqual([]);
  await userEvent.setup().click(screen.getByTestId("button-edit-org-o1"));
  await waitFor(() => expect(screen.getByTestId("input-org-name")).toHaveProperty("value", "본부"));
  // Only authored data and native language names may remain in Korean.
  expect(hangul().filter(text => !/^(본부|한국어)/.test(text.trim()))).toEqual([]);
});

it("shows the override screen and built-in examples in English", async () => {
  renderWithClient(<ScenarioOverrideManager />);
  await waitFor(() => expect(api).toHaveBeenCalledWith("GET", "/api/admin/scenario-overrides/options?lang=en"));
  expect(hangul()).toEqual([]);
});
