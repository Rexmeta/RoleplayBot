// @vitest-environment happy-dom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../client/src/lib/i18n";
import { AnnouncementBell } from "../../client/src/components/announcements/AnnouncementBell";
import { AnnouncementManager } from "../../client/src/components/announcements/AnnouncementManager";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/queryClient", () => ({ apiRequest: api, queryClient: {} }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1", role: "admin" } }) }));

let items: any[] = [];
beforeEach(() => {
  items = [{ id: "a1", title: "점검 안내", content: "내일 점검합니다.", createdAt: "2026-12-22T00:00:00Z", read: false }];
  api.mockReset();
  api.mockImplementation(async (method: string) => {
    if (method === "POST") items = items.map(item => ({ ...item, read: true }));
    const snapshot = items;
    return { json: async () => snapshot };
  });
});
afterEach(cleanup);
const wrap = (node: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

describe("announcements", () => {
  it("shows the unread mark until the announcement is opened", async () => {
    wrap(<AnnouncementBell />);
    expect((await screen.findByTestId("notifications-unread")).textContent).toBe("1");
    fireEvent.click(screen.getByTestId("sidebar-notifications"));
    fireEvent.click(await screen.findByTestId("announcement-a1"));
    expect(screen.getByText("내일 점검합니다.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("notifications-unread")).toBeNull());
    expect(api).toHaveBeenCalledWith("POST", "/api/announcements/a1/read");
  });

  it("creates an announcement and deletes only after confirmation", async () => {
    wrap(<AnnouncementManager />);
    await screen.findByTestId("announcement-delete-a1");
    fireEvent.click(screen.getByTestId("announcement-create"));
    expect((screen.getByTestId("announcement-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(document.getElementById("announcement-title")!, { target: { value: "새 소식" } });
    fireEvent.change(document.getElementById("announcement-content")!, { target: { value: "본문" } });
    fireEvent.click(screen.getByTestId("announcement-save"));
    await waitFor(() => expect(api).toHaveBeenCalledWith("POST", "/api/announcements", { title: "새 소식", content: "본문" }));
    fireEvent.click(await screen.findByTestId("announcement-delete-a1"));
    expect(api).not.toHaveBeenCalledWith("DELETE", expect.anything());
    fireEvent.click(screen.getByTestId("announcement-delete-confirm"));
    await waitFor(() => expect(api).toHaveBeenCalledWith("DELETE", "/api/announcements/a1"));
  });
});
