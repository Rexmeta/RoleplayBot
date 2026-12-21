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
- 후속 개발 순서는 관리자 매핑·버전 관리, 자동 전후 행동 판정과 검토, 다회 대화 코칭, 집계 대시보드, 음성 및 외부 연동이다.

## 2차 구현 · 3일 복습 및 7일 재검증

기존 SKILLS_COACH_MAPPINGS 설정에 더해 migrations/20261217_skills_coach_tasks.sql을 적용하고 서버에서 SKILLS_COACH_PLANS_ENABLED=true를 설정한다. 기본값은 꺼짐이다. 적용 전 연습은 소급 생성하지 않는다. 중지할 때는 해당 플래그만 끄면 기존 개인 피드백과 재연습은 유지된다.

- 최초 평가가 목표 미만인 스킬을 재연습하고 상대방 응답이 성공적으로 저장되면 과제를 만든다. 기준 시각은 연습 저장 시점이다. 해당 평가 버전과 스킬의 추가 재연습은 같은 계획을 유지한다.
- 마이페이지에서 72시간 뒤 선택 복습, 168시간 뒤 무힌트 재검증이 열린다. 시간은 서버에서 검사한다. 복습을 하지 않아도 재검증은 열린다. 푸시·메일은 발송하지 않는다.
- 한국어 행동 3종에 서로 다른 장면을 각 8개씩 내장했다. 기존 v1 9문항과 신규 v2 15문항을 합쳐 행동별로 최대 네 쌍의 복습·재검증이 가능하다. 조직 내 같은 학습자에게 이미 배정한 장면과 공백과 문장부호를 제외했을 때 원본에 동일한 문장이 있는 장면을 건너뛴다. 하나만 남으면 재검증만 생성한다. 소진되면 추가 배정하지 않는다. 문항을 변경할 경우 기존 ID를 유지하고 새 버전을 추가한다.
- GET /api/coach/tasks는 일정만 반환한다. GET /api/coach/tasks/:id는 원문과 소유권을 다시 대조하고 기한이 지나야 내용을 제공한다. POST /api/coach/tasks/:id의 입력은 answer 문자열 하나다. 제출 순간 첫 답변을 고정하고 평가용 모델에 상대 발화, 기준과 답변을 전달한다. AI 판정은 개인 참고용이다. 인용할 근거가 없으면 판정을 보류한다. 코칭 연습의 답변과 결과는 coach_tasks에 보관하며 상위 연습 삭제 시 함께 삭제한다.
- 서버 응답 오류 시 최초 답변으로 최대 3회까지 판정 요청할 수 있다. 진행 중에는 120초간 중복 실행을 막는다. 마지막 요청까지 실패하면 판정 보류다. 완료된 결과 조회는 추가 모델 호출이 없다. 사용량·요금제 연동은 실제 공급자 환경에서 확인해야 한다.
- 스테이징 검증 시 별도 테스트 학습자에게만 과제를 생성한다. 해당 과제 ID의 due_at을 과거로 옮겨 화면과 첫 답변 잠금, 다른 사용자 접근 차단을 확인한다. 반복 제출 후 기존 feedbacks, LMS 성적, HR 통계가 그대로인지 대조한다.
- 테스트 명령은 npx vitest run tests/server/skillsCoach.test.ts tests/server/skillsCoachPlan.test.ts tests/server/skillsCoachApi.test.ts tests/client/DevelopmentPlan.test.tsx 이다. API 테스트는 DB 및 모델을 모의 처리한다.

## 재검증 후 개인 답변 비교

- 7일 재검증의 답변과 결과가 모두 저장된 뒤에만 본인 상세 조회에 reflection이 포함된다. 첫 장면의 상대 발화, 첫 답변과 인용 구절, 해당 과제를 생성한 재연습 답변과 예시 사용 여부를 새 상황의 답변과 비교한다. 이후 같은 장면에서 추가로 연습해도 기준 답변은 바뀌지 않는다. 과제 목록, 선택 복습, 판정 대기 중에는 돌려주지 않는다.
- AI 근거는 제출한 답변의 연속된 원문이어야 한다. 정규화 후 문자와 숫자가 두 글자 미만이거나 상대 발화에 그대로 포함되는 구절은 판정을 보류한다. 이 규칙은 이전 판정을 다시 열 때도 적용하며 저장된 원본 결과를 덮어쓰지 않는다. 단순 재인용을 걸러내는 보수적인 규칙이므로 타당한 요약도 보류될 수 있다. 문장의 의미나 실제 현업 성과를 검증하지는 않는다.
- 다시 써 보는 문장은 화면 상태로만 유지하고 과제를 닫으면 지운다. 서버 전송, 추가 AI 호출, 최초 답변 수정, LMS 성적 반환이나 HR 집계가 없다. 기존 계획 기능이 켜져 있으면 별도 마이그레이션은 필요 없다.

다음 범위는 운영자용 문항·매핑 관리, 다회 코칭 대화, 지연 재검증 집계와 검토 절차다.
