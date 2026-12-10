/**
 * 게스트 체험 대화(보이스·라이브 아바타 포함).
 * 방문자 1명당 로그인 불가 임시 사용자와 대화 1개를 만들고, 그 대화에만 쓰는 제한 토큰을 발급한다.
 * 회원 훈련 기록·분석과는 섞이지 않는다.
 */
import { randomBytes, randomUUID } from "node:crypto";
import type { GuestProfile } from "@shared/guestDemo";
import { storage } from "../storage";
import { generatePlayToken, hashPassword } from "../auth";
import { captureOrganizationRunSnapshot } from "./scenarios/organizationOverride";

export const GUEST_TRIAL_EMAIL_DOMAIN = "guest.invalid";
export const GUEST_TRIAL_TOKEN_SECONDS = 60 * 60;

interface DemoTarget {
  summary: { id: string; title: string };
  actor: any;
  scenario: { difficulty?: number };
}

export const guestTrials = {
  async start(demo: DemoTarget, profile: GuestProfile, language: string) {
    const user = await storage.createUser({
      email: `guest-${randomUUID()}@${GUEST_TRIAL_EMAIL_DOMAIN}`,
      password: await hashPassword(randomBytes(32).toString("base64url")),
      name: profile.name,
      preferredLanguage: language,
    } as any);
    const difficulty = Number(demo.scenario.difficulty) || 2;
    const binding = await captureOrganizationRunSnapshot(demo.summary.id, null, language);
    const scenarioRun = await storage.createScenarioRun({
      userId: user.id, scenarioId: demo.summary.id, scenarioName: demo.summary.title,
      ...binding, attemptNumber: 1, mode: "text", difficulty, status: "active",
    } as any);
    const personaRun = await storage.createPersonaRun({
      scenarioRunId: scenarioRun.id, personaId: demo.actor.id, language, personaName: demo.actor.name,
      personaSnapshot: {}, mbtiType: demo.actor.mbti ?? demo.actor.personaRef?.replace(/\.json$/i, "") ?? null,
      phase: 1, mode: "text", difficulty, status: "active",
    } as any);
    return { userId: user.id, scenarioRunId: scenarioRun.id, personaRunId: personaRun.id };
  },

  token(trial: { userId: string; personaRunId: string; scenarioId: string }, sessionRef: string) {
    return generatePlayToken(trial.userId, {
      playRunId: trial.personaRunId, playScenarioId: trial.scenarioId, playSessionId: sessionRef,
    }, GUEST_TRIAL_TOKEN_SECONDS);
  },

  async end(trial: { personaRunId: string; scenarioRunId: string }) {
    await storage.updatePersonaRun(trial.personaRunId, { status: "completed" } as any);
    await storage.updateScenarioRun(trial.scenarioRunId, { status: "completed" } as any);
  },
};
