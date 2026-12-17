# AI Skills Coach · mothle 파일럿

[전체 계획](PRD.md) 중 첫 텍스트 실습 경로를 구현했다. 기본 설정에서는 비활성이다. 기존 평가의 상세 점수와 근거를 읽으며, 조회할 때 모델을 호출하지 않는다. 재연습만 기존 conversation 모델에 연결한다.

## 활성화

1. 스테이징 PostgreSQL에 migrations/20261217_skills_coach.sql을 적용한다. 기존 앱과 동일한 DATABASE_URL을 사용한다.
2. 한국어 단일 상대역 연습 시나리오를 고른다. 현재 조직 소유이며 삭제되지 않은 시나리오만 지원한다. 평가용 시험, 외부 연동, 공식 진단 시나리오는 등록하지 않는다. 아래 쿼리로 조직, 시나리오, 평가 차원 키 후보를 확인한다. 결과의 행동 정의가 실제 평가 차원과 맞는지 확인한다.

~~~sql
SELECT DISTINCT s.organization_id, s.id, s.title, score->>'category' AS dimension_key
FROM scenarios s JOIN scenario_runs r ON r.scenario_id = s.id
JOIN persona_runs p ON p.scenario_run_id = r.id
JOIN feedbacks f ON f.persona_run_id = p.id
CROSS JOIN LATERAL jsonb_array_elements(f.scores) AS score
WHERE f.report_status = 'valid' AND p.mode = 'text' AND NOT s.is_deleted
AND s.organization_id IS NOT NULL;
~~~

3. 서버 환경변수 SKILLS_COACH_MAPPINGS에 다음 예시의 ID와 key를 실제 값으로 교체한 JSON 배열을 지정하고 재시작한다. key는 시나리오 내에서 중복될 수 없다. target은 해당 평가 차원 최대 점수 대비 목표 백분율이다. weight는 양수다. 등록된 모든 평가 버전에서 같은 키의 의미가 일치하는지 확인한다.

~~~json
[
  {"org":"ORG_ID","scenario":"SCENARIO_ID","key":"discovery","skill":"explore","target":80,"weight":40},
  {"org":"ORG_ID","scenario":"SCENARIO_ID","key":"perspective","skill":"confirm","target":80,"weight":30},
  {"org":"ORG_ID","scenario":"SCENARIO_ID","key":"agreement","skill":"agree","target":80,"weight":30}
]
~~~

4. 본인 계정에서 해당 텍스트 대화와 전체 시나리오를 완료하고 valid 평가를 확인한다. 마이페이지에서 최근 유효 평가 중 매핑된 역량 기록을 조회한다. 피드백 상단에서 대상 역량을 고른다. 저장된 원문이 현재 발화와 일치하고, 사용자 인용문이 한 발화에서만 확인되며 직전 상대 발화와 당시 시나리오·페르소나 스냅샷이 있을 때 재연습할 수 있다. 스냅샷이 없는 경우 새로 발행한 시나리오로 테스트한다. Ledger는 신규 세션에만 적용되므로 기존 기록을 강제로 변환하지 않는다.
5. 비활성화하려면 환경변수를 제거하고 재시작한다. 기존 피드백과 연습 데이터는 그대로 유지된다. 연습 답변과 생성 응답은 coach_attempts에 저장되며 원본 피드백 또는 계정 삭제 시 함께 삭제된다.

## 검증 및 제약

- npx vitest run tests/server/skillsCoach.test.ts 후 npm run check 및 npm run build를 전체 체크아웃에서 실행한다.
- GET /api/coach/me, GET /api/coach/runs/:id, POST /api/coach/runs/:id/replay에서 타인·타 조직 요청은 원문을 반환하지 않아야 한다. 관리자 대리 열람은 지원하지 않는다. id는 personaRuns.id다.
- 테스트 모델로 같은 요청 UUID를 다시 전송했을 때 완료된 원래 응답을 반환하고 호출이 늘지 않는지 확인한다. 동시 요청은 원본 피드백별로 하나만 허용한다. 3분 이상 남아 있는 pending 작업은 새 ID로 재시도할 수 있다. 실패와 대기 포함 피드백당 총 10건으로 제한한다.
- 전후 발화와 상대 반응을 나란히 확인한다. 원래 평가, HR 통계, LMS 점수는 변화가 없어야 한다. 모델 호출에는 기존 요금제 한도 검사가 적용된다. 실제 토큰 차감과 비용 대사는 운영 전 별도 검증한다.
- 인용은 위치를 추측하지 않고 고유한 텍스트 일치로 확인한다. 대상 행동의 인과관계는 판정하지 않는다. 개인 기록은 기존 점수를 시나리오와 기준 버전별로 보여주며 독립 숙련도 인증이 아니다.
- 후속 개발 순서는 관리자 매핑·버전 관리, 자동 전후 행동 판정과 검토, 다회 대화 코칭, 3일 복습과 7일 비공개 재검증, 집계 대시보드, 음성 및 외부 연동이다.
