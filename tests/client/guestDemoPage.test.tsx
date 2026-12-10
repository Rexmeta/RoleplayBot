// @vitest-environment happy-dom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const login = vi.hoisted(() => vi.fn(async () => ({ success: true })));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string, o: any = {}) => o?.defaultValue ?? key }) }));
vi.mock("../../client/src/hooks/useAuth", () => ({ useAuth: () => ({ guestLogin: login }) }));
vi.mock("../../client/src/components/guest/GuestTrialRoom", () => ({ GuestTrialRoom: () => <div>trial-room</div> }));
vi.mock("../../client/src/lib/guestDemo", async importOriginal => ({
  ...await importOriginal<typeof import("../../client/src/lib/guestDemo")>(),
  guestDemoRequest: vi.fn(), activateGuestTrialToken: vi.fn(),
}));

import GuestDemoPage from "../../client/src/pages/GuestDemoPage";
import { guestDemoRequest } from "../../client/src/lib/guestDemo";

const api = vi.mocked(guestDemoRequest);
const scenario = { id: "demo", title: "A new workplace", description: "Practice.", situation: "New.", partner: { name: "Sam", role: "Lead" }, liveAvatar: true };

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("shows voice/live-avatar badges, asks for visitor info in a popup, then opens the trial room", async () => {
  api.mockResolvedValueOnce({ scenarios: [scenario], progress: null, trial: null });
  api.mockResolvedValueOnce({ scenarioId: "demo", personaId: "p", personaRunId: "r", ended: false, token: "t" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { hook } = memoryLocation({ path: "/guest-demo" });
  render(<QueryClientProvider client={client}><Router hook={hook}><GuestDemoPage /></Router></QueryClientProvider>);
  expect(await screen.findByText("라이브 아바타")).toBeTruthy();
  expect(screen.getByText("음성 대화")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /start/i }));
  fireEvent.change(await screen.findByLabelText("이름 (필수)"), { target: { value: "Kim" } });
  fireEvent.change(screen.getByLabelText("이메일 또는 연락처 (필수)"), { target: { value: "kim@example.com" } });
  const submit = screen.getByRole("button", { name: "체험 시작" }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(submit);
  expect(await screen.findByText("trial-room")).toBeTruthy();
  expect(api).toHaveBeenCalledWith("/api/guest/demo/trial", { scenarioId: "demo", profile: { name: "Kim", organization: "", contact: "kim@example.com", consent: true } });
});
