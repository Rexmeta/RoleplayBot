/**
 * 외부 연결 대화창이 앱의 롤플레이 화면을 그대로 쓰기 위한 세션 전용 임시 사용자.
 * - 외부 세션 1개당 사용자 1명, 로그인 불가(무작위 비밀번호), 해당 대화에만 쓰는 제한 토큰만 발급한다.
 * - 대화 기록은 이 임시 사용자 소유로 연결되어 회원 훈련 기록과 섞이지 않는다.
 */
import { randomBytes } from "crypto";
import { eq } from "drizzle-orm";
import { personaRuns, scenarioRuns } from "@shared/schema";
import { db, storage } from "../storage";
import { generatePlayToken, hashPassword } from "../auth";

export const PLAY_PROXY_EMAIL_DOMAIN = "play.invalid";

export async function bindPlayProxyUser(session: { id: string; personaRunId: string | null; scenarioId: string; language?: string | null }, accessExpiresAt: Date) {
  if (!session.personaRunId) throw new Error("play_session_without_run");
  const email = `play-${session.id}@${PLAY_PROXY_EMAIL_DOMAIN}`;
  let user = await storage.getUserByEmail(email);
  if (!user) {
    user = await storage.createUser({
      email,
      password: await hashPassword(randomBytes(32).toString("base64url")),
      name: "외부 연결 사용자",
      preferredLanguage: session.language ?? "ko",
    });
  }
  const [run] = await db.select({ scenarioRunId: personaRuns.scenarioRunId }).from(personaRuns)
    .where(eq(personaRuns.id, session.personaRunId)).limit(1);
  if (!run) throw new Error("play_run_not_found");
  await db.update(scenarioRuns).set({ userId: user.id }).where(eq(scenarioRuns.id, run.scenarioRunId));
  const ttl = (accessExpiresAt.getTime() - Date.now()) / 1000;
  return {
    userId: user.id,
    token: generatePlayToken(user.id, {
      playRunId: session.personaRunId, playScenarioId: session.scenarioId, playSessionId: session.id,
    }, ttl),
  };
}
