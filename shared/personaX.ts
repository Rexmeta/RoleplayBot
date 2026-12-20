/**
 * PersonaX(자유 대화) 합성 scenarioId 판별 기준. 서버·클라이언트 공용.
 * PersonaX와 롤플레이는 같은 실행 테이블을 쓰므로 접두사로만 구분된다.
 */
export const PERSONA_X_FREE_CHAT_ID = '__free_chat__';
export const PERSONA_X_USER_PERSONA_PREFIX = '__user_persona__:';
export const PERSONA_X_MBTI_PERSONA_PREFIX = '__mbti_persona__:';

export function isPersonaXScenarioId(scenarioId: string | null | undefined): boolean {
  if (typeof scenarioId !== 'string' || !scenarioId) return false;
  return scenarioId === PERSONA_X_FREE_CHAT_ID ||
    scenarioId.startsWith(PERSONA_X_USER_PERSONA_PREFIX) ||
    scenarioId.startsWith(PERSONA_X_MBTI_PERSONA_PREFIX);
}

/** SQL LIKE 접두사 패턴. `_`는 LIKE 와일드카드이므로 이스케이프한다. */
const escapeLike = (v: string) => v.replace(/[\\_%]/g, m => `\\${m}`);
export const PERSONA_X_LIKE_PATTERNS = [
  `${escapeLike(PERSONA_X_USER_PERSONA_PREFIX)}%`,
  `${escapeLike(PERSONA_X_MBTI_PERSONA_PREFIX)}%`,
] as const;
