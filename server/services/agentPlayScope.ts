/**
 * 외부 연결 대화창 토큰이 호출할 수 있는 API 허용 목록.
 * 토큰은 외부 세션 하나(대화 1개)에 묶여 있고, 다른 대화·관리·결제 API는 모두 거부한다.
 */
export interface PlayTokenBinding { playRunId?: string; playScenarioId?: string }

// 대화 화면이 쓰는 읽기 전용·공통 API (대화 ID가 경로에 없는 것들).
const COMMON_PREFIXES = [
  "/api/auth/user",
  "/api/auth/realtime-token",
  "/api/scenario-runs",
  "/api/persona-runs",
  "/api/settings",
  "/api/system-settings",
  "/api/languages",
  "/api/i18n",
  "/api/media",
  "/api/objects",
  "/api/personas",
  "/api/evaluation-criteria/active",
  "/api/live-avatar/config",
];

// 경로의 첫 ID 세그먼트가 묶인 대화와 같아야 하는 API.
const RUN_SCOPED_PREFIXES = [
  "/api/conversations/",
  "/api/live-avatar/conversations/",
  "/api/tavus/conversations/",
  "/api/simulation/",
  "/api/feedback/",
  "/api/voice/",
];

export function isPlayRequestAllowed(url: string, binding: PlayTokenBinding, method = "GET"): boolean {
  const path = decodeURIComponent((url || "").split("?")[0]);
  if (!binding.playRunId) return true;
  if (path.includes("..")) return false;
  // 삭제·언어 변경 같은 변경 요청은 외부 대화창에서 쓰지 않는다.
  if (!["GET", "HEAD", "POST", "OPTIONS"].includes(method.toUpperCase())) return false;
  if (method.toUpperCase() === "POST" && path === "/api/conversations") return false;
  if (path.startsWith("/api/scenarios/")) {
    return path.split("/")[3] === binding.playScenarioId;
  }
  for (const prefix of RUN_SCOPED_PREFIXES) {
    if (path.startsWith(prefix)) return path.slice(prefix.length).split("/")[0] === binding.playRunId;
  }
  return COMMON_PREFIXES.some(prefix => path === prefix || path.startsWith(`${prefix}/`));
}
