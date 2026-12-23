// @vitest-environment happy-dom
import React from "react";
import { readFileSync } from "fs";
import { join } from "path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../client/src/lib/i18n";
import { UserProfileMenu } from "../../client/src/components/UserProfileMenu";
import { PersonalSettingsPanel } from "../../client/src/components/PersonalSettingsPanel";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1", name: "Tester", email: "tester@example.com", role: "admin" }, logout: vi.fn() }),
}));

vi.mock("@/components/announcements/useAnnouncements", () => ({
  ANNOUNCEMENTS_KEY: "/api/announcements",
  useAnnouncements: () => ({ data: [], isError: false, refetch: vi.fn() }),
}));

const wrap = (node: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
const openMenu = () => fireEvent.keyDown(screen.getByTestId("mypage-button"), { key: "Enter" });
const movedItems = ["menu-profile-edit", "menu-integration", "menu-language", "menu-role-badge"];

afterEach(cleanup);

describe("personal settings placement", () => {
  it("removes the moved items from the header menu when the sidebar shows them", () => {
    wrap(<UserProfileMenu hidePersonalSettings />);
    openMenu();
    expect(screen.getByTestId("menu-logout")).toBeTruthy();
    expect(screen.getByTestId("menu-system-admin")).toBeTruthy();
    movedItems.forEach(id => expect(screen.queryByTestId(id)).toBeNull());
    expect(screen.queryByText("tester@example.com")).toBeNull();
  });

  it("keeps them in the header menu where there is no sidebar", () => {
    wrap(<UserProfileMenu />);
    openMenu();
    movedItems.forEach(id => expect(screen.getByTestId(id)).toBeTruthy());
    expect(screen.getByText("tester@example.com")).toBeTruthy();
  });

  it("lays out name, settings and notifications in one row with the moved items inside", () => {
    wrap(<PersonalSettingsPanel />);
    const press = (id: string) => fireEvent.keyDown(screen.getByTestId(id), { key: "Enter" });
    const close = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByTestId("sidebar-notifications")).toBeTruthy();
    press("sidebar-account");
    ["sidebar-profile-edit", "sidebar-role-badge", "sidebar-email"].forEach(id => expect(screen.getByTestId(id)).toBeTruthy());
    close();
    press("sidebar-settings");
    ["sidebar-language-ko", "sidebar-integration"].forEach(id => expect(screen.getByTestId(id)).toBeTruthy());
    close();
    fireEvent.click(screen.getByTestId("sidebar-notifications"));
    expect(screen.getByTestId("sidebar-notifications-empty")).toBeTruthy();
  });

  it("does not lock body scroll when opening sticky header or sidebar menus", () => {
    wrap(
      <>
        <UserProfileMenu hidePersonalSettings />
        <PersonalSettingsPanel />
      </>
    );

    openMenu();
    expect(screen.getByTestId("menu-logout")).toBeTruthy();
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(false);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    fireEvent.keyDown(screen.getByTestId("sidebar-account"), { key: "Enter" });
    expect(screen.getByTestId("sidebar-profile-edit")).toBeTruthy();
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(false);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    fireEvent.keyDown(screen.getByTestId("sidebar-settings"), { key: "Enter" });
    expect(screen.getByTestId("sidebar-language-ko")).toBeTruthy();
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(false);

    const css = readFileSync(join(process.cwd(), "client/src/index.css"), "utf8");
    const htmlBlock = css.match(/html\s*\{[^}]*\}/)?.[0] ?? "";
    expect(htmlBlock).not.toMatch(/overflow-x\s*:\s*hidden/);
  });
});
