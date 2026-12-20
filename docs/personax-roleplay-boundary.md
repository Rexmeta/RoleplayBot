# PersonaX와 롤플레이의 공유·독립 경계

PersonaX(`/free-chat`, 합성 `scenarioId`: `__user_persona__:*`, `__mbti_persona__:*`, `__free_chat__`)는 독립 서비스다. 운영 기술은 롤플레이와 같은 계층을 쓰고, 프롬프트·콘텐츠·평가는 분리한다. 판별 기준은 `shared/personaX.ts`의 `isPersonaXScenarioId`.

## 공통 계층 (롤플레이와 공유)

| 계층 | 위치 | 비고 |
|---|---|---|
| 대화 언어 정책 | `shared/conversationLanguage.ts`, `persona_runs.language` | 실행 시작 시 결정·저장, 실행 중 고정 (`start-chat`이 `language`를 받거나 프로필 언어로 결정) |
| AI 제공자 | `server/services/aiServiceFactory.ts`, `providers/*` | 텍스트 응답 생성. PersonaX 레이어는 `personaXPromptSection`으로 주입 |
| 음성 서비스 | `server/services/realtimeVoiceService.ts`, `voice/*` | 세션·재연결·barge-in·전사 |
| 감정 분석 | `voice/emotionAnalyzer.ts`, 응답 메타 | 표정 동기화 |
| 사용량 기록 | `aiUsageTracker`, `ai_usage_logs` | 토큰 쿼터 포함 |
| 채팅·음성 UI | `ChatWindow`, 음성 오버레이 | PersonaX는 `isPersonaMode`로 표시만 다름 |

## 독립 계층 (PersonaX 전용)

| 계층 | 위치 | 비고 |
|---|---|---|
| 프롬프트 | `server/services/personaX/personaXPrompt.ts` | 단일 빌더. 텍스트·음성 본문 동일, 마지막 "출력 형식" 줄만 모드별 |
| 페르소나 저장 | `user_personas`, `user_persona_likes`, 실행 `personaSnapshot` | 롤플레이 MBTI 페르소나와 별개 |
| 장면 | `persona_user_scenes`, `personaSnapshot.scene` | 텍스트·음성 프롬프트 모두 반영 |
| 선발화 | 캐릭터가 먼저 말함 | 롤플레이는 사용자 선발화 |
| 분석 | 제외 | `analytics`는 PersonaX 실행을 집계하지 않음 |

## 적용되지 않는 것 (코드·테스트로 고정)

- 조직 오버라이드 (`_overridePromptBlock`, `_organizationOverride`)
- 문화 지도 (`buildScenarioCultureLayer`는 PersonaX 시나리오에서 빈 문자열)
- 평가·시뮬레이션 (평가 하네스, 흐름 그래프, NPC 시뮬레이션 상태, 피드백 루브릭)

검증: `tests/server/personaXPrompt.test.ts`.

## 난이도

PersonaX 프롬프트는 텍스트·음성 모두 같은 난이도 지침(`getTextModeGuidelines`)을 반영한다. 난이도 값은 실행의 `persona_runs.difficulty`(음성은 ledger 바인딩 우선)에서 읽는다.
