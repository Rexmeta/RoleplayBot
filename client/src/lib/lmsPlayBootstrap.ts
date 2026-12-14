import { installTokenShim } from "./playBootstrap";

export interface LmsPlaySession {
  launchId: string;
  protocol: "lti13" | "scorm12" | "scorm2004";
  appToken: string;
  accessToken: string;
  personaRunId: string;
  scenarioId: string;
  personaId: string;
  language: string;
  passingScore: number;
  lmsUserName: string | null;
  scenarioTitle: string;
  personaName: string | null;
  allowedOrigins: string[];
}

declare global {
  interface Window {
    __LMS_PLAY__?: LmsPlaySession;
  }
}

const LMS_PLAY_PATH = /^\/lms-play\/(lml_[A-Za-z0-9_-]+)\/?$/;

export function isLmsPlayPath(pathname = window.location.pathname): boolean {
  return LMS_PLAY_PATH.test(pathname);
}

export async function bootstrapLmsPlay(): Promise<{ ok: true } | { ok: false }> {
  const match = LMS_PLAY_PATH.exec(window.location.pathname);
  if (!match) return { ok: false };
  installTokenShim(() => window.__LMS_PLAY__?.appToken ?? null);
  try {
    const res = await fetch("/api/lms/play/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: match[1] }),
    });
    if (!res.ok) return { ok: false };
    window.__LMS_PLAY__ = await res.json();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function notifyLmsParent(type: string, extra: Record<string, unknown> = {}) {
  const play = window.__LMS_PLAY__;
  if (!play || window.parent === window) return;

  let targetOrigin = "*";
  if (play.allowedOrigins.length > 0) {
    let candidate: string | null = null;
    try {
      candidate = (window.location as any).ancestorOrigins?.[0] ?? null;
    } catch {
      /* ignore */
    }
    if (!candidate && document.referrer) {
      try {
        candidate = new URL(document.referrer).origin;
      } catch {
        /* ignore */
      }
    }
    const matched =
      candidate && play.allowedOrigins.includes(candidate)
        ? candidate
        : play.allowedOrigins.length === 1
          ? play.allowedOrigins[0]
          : null;
    if (!matched) return;
    targetOrigin = matched;
  }

  window.parent.postMessage(
    {
      source: "roleplayx-lms",
      type,
      launchId: play.launchId,
      protocol: play.protocol,
      ...extra,
    },
    targetOrigin,
  );
}
