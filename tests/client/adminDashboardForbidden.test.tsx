// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminDashboard from "../../client/src/pages/admin-dashboard";

vi.mock("../../client/src/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1", role: "user", name: "U", email: "u@example.com" }, logout: vi.fn() }),
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("admin dashboard when analytics are refused", () => {
  it("renders instead of treating the error body as statistics", async () => {
    const forbidden = vi.fn(async (input: RequestInfo | URL) => String(input).includes("/api/admin/analytics/")
      ? new Response(JSON.stringify({ message: "Forbidden" }), { status: 403 })
      : new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", forbidden);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminDashboard /></QueryClientProvider>);
    expect(await screen.findByTestId("admin-dashboard")).toBeTruthy();
    expect(forbidden).toHaveBeenCalled();
  });
});
