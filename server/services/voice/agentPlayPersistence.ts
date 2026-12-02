/**
 * 외부 연결 대화창(음성)의 확정된 발화를 에이전트 세션의 대화 기록에 순서대로 저장한다.
 * 종료 시 flushAgentVoiceWrites로 대기 중인 저장이 끝난 뒤에 피드백을 만든다.
 */
import { storage } from "../../storage";

export const AGENT_PLAY_VOICE_SESSION_PREFIX = "agentplay-";

interface RunState { chain: Promise<void>; turnIndex: number | null; seen: Set<string>; }
const runs = new Map<string, RunState>();

function stateFor(runId: string): RunState {
  let s = runs.get(runId);
  if (!s) { s = { chain: Promise.resolve(), turnIndex: null, seen: new Set() }; runs.set(runId, s); }
  return s;
}

export function isAgentPlayVoiceSession(sessionId: string): boolean {
  return sessionId.startsWith(AGENT_PLAY_VOICE_SESSION_PREFIX);
}

export function persistAgentVoiceMessage(runId: string, msg: {
  sender: "user" | "ai"; text: string; dedupeKey?: string | null; emotion?: string | null; emotionReason?: string | null;
}): void {
  const text = msg.text.trim();
  if (!text) return;
  const s = stateFor(runId);
  if (msg.dedupeKey) {
    const key = `${msg.sender}:${msg.dedupeKey}`;
    if (s.seen.has(key)) return;
    s.seen.add(key);
  }
  s.chain = s.chain.then(async () => {
    if (s.turnIndex === null) {
      const existing = await storage.getChatMessagesByPersonaRun(runId).catch(() => []);
      s.turnIndex = existing.filter((m: any) => m.sender === "user").length;
    }
    if (msg.sender === "user") s.turnIndex += 1;
    await storage.createChatMessage({
      personaRunId: runId, sender: msg.sender, message: text, turnIndex: Math.max(1, s.turnIndex),
      ...(msg.sender === "ai" ? { emotion: msg.emotion ?? null, emotionReason: msg.emotionReason ?? null } : {}),
    } as any);
  }).catch(error => { console.error("[agentPlay] voice message persist failed:", error); });
}

/** 대기 중인 음성 발화 저장이 모두 끝날 때까지 기다린다. */
export async function flushAgentVoiceWrites(runId: string): Promise<void> {
  await runs.get(runId)?.chain;
}

export function forgetAgentVoiceRun(runId: string): void {
  runs.delete(runId);
}
