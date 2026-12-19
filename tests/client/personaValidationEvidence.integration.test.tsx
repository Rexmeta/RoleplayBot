// @vitest-environment happy-dom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const fakes = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("../../client/src/lib/queryClient", () => ({ apiRequest: fakes.api }));
vi.mock("../../client/src/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "admin" } }) }));
vi.mock("livekit-client", () => ({
  Track: { Kind: { Video: "video", Audio: "audio" } },
  RoomEvent: {
    TrackSubscribed: "sub", TrackUnsubscribed: "unsub",
    AudioPlaybackStatusChanged: "playback", Disconnected: "disconnected",
  },
  Room: class {},
}));

import { PersonaAvatarValidationPanel } from "../../client/src/components/admin/PersonaAvatarValidationPanel";

const assetId = "12345678-1234-4234-8234-123456789abc";
const base = `/api/admin/personas/live-avatar/assets/${assetId}/validation`;
const response = (value: unknown) => ({ json: async () => value });
const onReported = vi.fn();

beforeEach(() => {
  onReported.mockReset();
  fakes.api.mockReset().mockImplementation(async (method: string, url: string) => {
    const path = url.split("?")[0];
    if (method === "GET" && path === `${base}/preflight`) {
      return response({ ready: false, aiReady: true, creationUncertain: false, missingScopes: [], sessions: [] });
    }
    if (method === "POST" && path === `${base}/sessions`) {
      throw new Error("fixture admission blocked");
    }
    throw new Error(`Unexpected fixture request: ${method} ${path}`);
  });
});
afterEach(cleanup);

describe("persona avatar router connection panel", () => {
  it("uses the selected asset endpoint and does not expose the removed playback-report flow", async () => {
    render(<PersonaAvatarValidationPanel assetId={assetId} assetName="오프라인 커스텀" onReported={onReported} />);

    expect(await screen.findByRole("button", { name: "아바타 연결" })).toBeTruthy();
    expect(screen.getByText("오프라인 커스텀 · 아바타 라우터 연결")).toBeTruthy();
    expect(String(fakes.api.mock.calls[0][1])).toContain(`${base}/preflight?_=`);
    expect(screen.queryByRole("button", { name: "재생 확인 보고" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "아바타 연결" }));
    await waitFor(() => expect(fakes.api).toHaveBeenCalledWith("POST", `${base}/sessions`, {}));
    expect(fakes.api.mock.calls.some((call: unknown[]) => String(call[1]).endsWith("/report"))).toBe(false);
    expect(onReported).not.toHaveBeenCalled();
  });
});
