import { installTokenShim } from "@/lib/playBootstrap";
export class GuestDemoError extends Error {
  constructor(readonly code: string) { super(code); }
}

export async function guestDemoRequest<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "include",
    ...(body === undefined ? {} : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new GuestDemoError(typeof data?.code === "string" ? data.code : "guest_unavailable");
  }
  return data;
}

// 체험 대화 전용 토큰. 브라우저에 저장된 실제 로그인 정보는 읽지도 쓰지도 않고 메모리에서만 쓴다.
let guestToken: string | null = null;
let shimInstalled = false;

export function activateGuestTrialToken(token: string) {
  guestToken = token;
  if (shimInstalled) return;
  shimInstalled = true;
  installTokenShim(() => guestToken);
}
