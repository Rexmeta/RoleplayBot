/**
 * 외부 연결 대화창(/play/:token) 부트스트랩.
 * 링크를 한 번 사용(redeem)해 이 대화 전용 토큰을 받고, 앱이 쓰는 로그인 토큰 자리에
 * 메모리 토큰을 끼워 넣는다. 브라우저 저장소의 실제 로그인 정보는 읽지도 쓰지도 않는다.
 */
export interface PlaySession {
  appToken: string;
  accessToken: string;
  sessionId: string;
  externalSessionId: string | null;
  personaRunId: string;
  scenarioId: string;
  personaId: string;
  language: string;
  allowedOrigins: string[];
}

declare global { interface Window { __PLAY__?: PlaySession } }

const PLAY_PATH = /^\/play\/(pll_[A-Za-z0-9_-]+)\/?$/;

export function isPlayPath(pathname = window.location.pathname): boolean {
  return PLAY_PATH.test(pathname);
}

export function installTokenShim(getToken: () => string | null) {
  const proto = Storage.prototype;
  const original = { get: proto.getItem, set: proto.setItem, remove: proto.removeItem };
  proto.getItem = function (key: string) { return key === "authToken" ? getToken() : original.get.call(this, key); };
  proto.setItem = function (key: string, value: string) { if (key !== "authToken") original.set.call(this, key, value); };
  proto.removeItem = function (key: string) { if (key !== "authToken") original.remove.call(this, key); };
}

export async function bootstrapPlay(): Promise<{ ok: true } | { ok: false }> {
  const match = PLAY_PATH.exec(window.location.pathname);
  if (!match) return { ok: false };
  installTokenShim(() => window.__PLAY__?.appToken ?? null);
  try {
    const res = await fetch("/api/v1/agent/play/redeem", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: match[1] }),
    });
    if (!res.ok) return { ok: false };
    window.__PLAY__ = await res.json();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function notifyPlayParent(type: string, extra: Record<string, unknown> = {}) {
  const play = window.__PLAY__;
  if (!play || window.parent === window) return;
  let candidate: string | null = null;
  try { candidate = window.location.ancestorOrigins?.[0] ?? null; } catch { /* ignore */ }
  if (!candidate && document.referrer) { try { candidate = new URL(document.referrer).origin; } catch { /* ignore */ } }
  const origin = candidate && play.allowedOrigins.includes(candidate) ? candidate
    : play.allowedOrigins.length === 1 ? play.allowedOrigins[0] : null;
  if (!origin) return;
  window.parent.postMessage({ source: "avatar-router", type, sessionId: play.sessionId, externalSessionId: play.externalSessionId, ...extra }, origin);
}
