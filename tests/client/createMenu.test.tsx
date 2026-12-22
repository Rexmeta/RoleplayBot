// @vitest-environment happy-dom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../client/src/lib/i18n";
import { CreateMenu } from "../../client/src/components/CreateMenu";
import { useCreateRequest } from "../../client/src/hooks/useCreateRequest";

const auth = vi.hoisted(() => ({ user: {} as Record<string, unknown> }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));

const open = () => fireEvent.keyDown(screen.getByTestId("create-menu"), { key: "Enter" });
function Receiver({ onOpen, ready }: { onOpen: () => void; ready: boolean }) {
  useCreateRequest("persona", onOpen, ready);
  return null;
}

beforeEach(() => window.history.replaceState(null, "", "/home"));
afterEach(cleanup);

describe("sidebar new menu", () => {
  it("is hidden from learners", () => {
    auth.user = { role: "user" };
    render(<CreateMenu />);
    expect(screen.queryByTestId("create-menu")).toBeNull();
  });

  it("offers organization creation only to admins and company-level operators", () => {
    auth.user = { role: "operator", assignedCompanyId: "c", assignedOrganizationId: "o" };
    render(<CreateMenu />);
    open();
    expect(screen.getByTestId("create-menu-scenario")).toBeTruthy();
    expect(screen.queryByTestId("create-menu-organization")).toBeNull();
  });

  it("opens the chosen create dialog once, after the content is ready", () => {
    auth.user = { role: "admin" };
    const onOpen = vi.fn();
    const view = render(<><CreateMenu /><Receiver onOpen={onOpen} ready={false} /></>);
    open();
    fireEvent.click(screen.getByTestId("create-menu-persona"));
    expect(window.location.pathname + window.location.search).toBe("/admin-management?tab=manage-personas&create=persona");
    expect(onOpen).not.toHaveBeenCalled();
    view.rerender(<><CreateMenu /><Receiver onOpen={onOpen} ready /></>);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("?tab=manage-personas");
  });
});
