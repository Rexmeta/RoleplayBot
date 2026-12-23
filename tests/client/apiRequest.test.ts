// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../../client/src/lib/queryClient";

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("apiRequest resilience", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("retries when the readiness gate returns 503 Service is starting and succeeds once ready", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, { message: "Service is starting", initStatus: "running_migrations" }))
      .mockResolvedValueOnce(jsonResponse(200, { id: "cat-1", name: "영업" }));
    vi.stubGlobal("fetch", fetchMock);

    const pending = apiRequest("POST", "/api/admin/categories", { name: "영업" });
    await vi.advanceTimersByTimeAsync(1500);
    const res = await pending;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await res.json()).toEqual({ id: "cat-1", name: "영업" });
  });

  it("does not retry ordinary 503 errors that are not from the startup readiness gate", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(503, { message: "Downstream unavailable" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("POST", "/api/admin/categories", { name: "영업" })).rejects.toThrow("503:");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("translates browser network TypeError (Failed to fetch) into a clear Korean connection error", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("POST", "/api/admin/categories", { name: "영업" })).rejects.toThrow(
      "서버에 연결할 수 없습니다. 네트워크 상태나 서버 재시작 여부를 확인한 뒤 다시 시도해주세요.",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("preserves AbortError without wrapping it", async () => {
    const abortError = new DOMException("Aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(abortError));

    await expect(apiRequest("POST", "/api/admin/categories", { name: "영업" })).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
