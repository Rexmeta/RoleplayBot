# P1-B 교육 전후 역량 변화

관리자 대시보드의 성과 탭에서 과정별 집계를 확인한다. 개인 화면의 7일 육성계획은 본인의 기존 코칭 역량 기록을 사용한다. 최근 점수의 목표 대비 부족 비율에 가중치를 곱해 최대 세 항목을 추천한다. 추천 내용은 별도로 저장하거나 관리자에게 전달하지 않는다. 이행 여부 추적과 알림은 포함하지 않는다.

## 기존 LMS 사용 조직

[읽기 전용 LMS 연동](lms-impact.md)을 사용한다. 아래 로컬 테이블 생성과 이수 명단 입력 절차는 건너뛴다.

## 기존 로컬 분석 모드의 스테이징 설정

1. [평가 권한](assessment-access.md)과 [게이트웨이](roleplay-gateway.md)를 먼저 설정한다. 평가 시작 전에 시나리오 열람 권한을 부여한다. 승인 기간은 사전 평가와 보고서 조회 시점을 모두 포함해야 한다. 기존 평가에 권한을 소급 부여하지 않는다.
2. DB 백업 후 migrations/20261221_hrd_impact.sql을 적용한다. 앱 계정에는 두 테이블의 SELECT 권한을 부여한다. 사용자 익명화 작업을 실행하는 계정에는 트리거가 사용할 hrd_completions DELETE 권한도 필요하다. 평가 시간은 UTC 기준 timestamp로 가정한다.
3. 승인된 운영자가 과정과 실제 이수 명단을 등록한다. 자동 LMS 동기화나 등록 화면은 없다. 아래 예시는 psql 변수 org, scenario, learner, completed_at을 사용한다. 예시 날짜와 목표는 실제 과정에 맞게 교체한다.

~~~sql
INSERT INTO hrd_programs
 (org,scenario,title,before_from,training_start,training_end,after_until,targets)
SELECT organization_id,id,'리더 면담 실습','2027-01-01 00:00+09',
 '2027-01-10 09:00+09','2027-01-10 18:00+09','2027-02-10 00:00+09',
 '[{"key":"listeningEmpathy","name":"경청과 공감","job":"영업","grade":"L1","target":85}]'::jsonb
FROM scenarios WHERE organization_id=:'org' AND id=:'scenario' AND NOT is_deleted
RETURNING id AS program \gset

-- 이수 확인 건별로 실행한다. 이수 당시의 정보가 일치하는 경우에만 디렉터리를 사용한다.
INSERT INTO hrd_completions(program,org,learner,completed_at,department,grade,job)
SELECT p.id,p.org,i.user_id,:'completed_at'::timestamptz,
 trim(i.department),trim(i.title),trim(i.job_function)
FROM hrd_programs p
JOIN enterprise_identities i ON i.org_id=p.org
JOIN users u ON u.id=i.user_id AND u.organization_id=p.org
WHERE p.id=:'program' AND p.org=:'org' AND i.user_id=:'learner'
 AND i.enabled AND u.is_active AND NOT u.is_anonymized
 AND :'completed_at'::timestamptz >= p.training_start
 AND :'completed_at'::timestamptz < p.training_end;
~~~

디렉터리의 title이 직급과 다르면 HR 원장의 이수 당시 직급을 사용한다. 직무·직급·부서는 빈 값 없이 등록한다. 건별 INSERT 결과가 1건인지 확인한다. 목표는 1~500개로 구성하고 key는 평가 scores.category에 맞춘다. 같은 key의 이름은 동일하게 유지하고 직무·직급별 목표는 0 초과 100 이하 숫자로 한 번만 입력한다. 잘못된 목표는 조회 오류가 된다.

4. 원장 대조 후 아래 명령으로 해당 과정을 열고 서버에 HRD_IMPACT_ENABLED=true를 설정한다. 중지하려면 과정을 비활성화하거나 환경변수를 해제하고 서버를 재시작한다. 개인 추천은 이 설정과 독립적이다.

~~~sql
UPDATE hrd_programs SET enabled=true WHERE id=:'program' AND org=:'org';
~~~

## 집계 해석과 검증

- GET /api/analytics/hr/impact는 선택적으로 program 하나만 받는다. 활성 조직과 사용자, HR 권한, 평가자 배정, 유효 보고서, 과정 이수 조건을 확인한다. 개인 코칭, 대화 원문, 평가자 메모는 집계하지 않는다. 조직 전체는 조회 권한이 있는 이수자 중 비교 가능한 표본을 뜻한다.
- 사전은 before_from 이상 교육 시작 미만, 사후는 교육 종료 이상 after_until 미만이다. 시작과 완료가 해당 구간 안에 있어야 한다. 기업 게이트웨이 보고서에서 평가 언어와 실행 언어가 같고 기준 버전이 저장된 스냅샷과 일치해야 한다. 동일인·시나리오 버전·페르소나·난이도·모드·언어·모델명·평가기준 ID와 버전·항목·만점이 일치해야 한다. 조건별 최신 사전과 최신 사후를 대응시킨 후 가장 최근 사후가 있는 한 쌍만 개인별 항목별로 집계한다.
- 100점 환산 후 평균과 향상자 비율을 계산한다. 한 명이라도 목표 매핑이 없으면 해당 칸의 목표와 격차를 표시하지 않는다. 각 구분에서 5명 미만은 숨기고, 한 집단만 숨겨지면 다음으로 작은 집단도 숨긴다. 여러 과정이나 시점의 교차 비교로 인한 재식별 가능성은 남으므로 내려받은 TXT 보고서의 배포 범위를 제한한다.
- 과정 전체의 승인된 비용 cost_krw와 추정 편익 benefit_krw가 모두 있을 때만 예상 ROI를 (편익−비용) ÷ 비용 × 100으로 표시한다. 변화 점수를 금액으로 환산하지 않는다. 통제집단이 없어 교육의 인과효과로 단정할 수 없다.
- 스테이징에서 4명과 5명의 공개 경계, 서로 다른 버전과 이수 누락 제외, 권한 회수 후 재조회, 사용자 익명화 후 이수행 삭제, 다른 조직의 과정 ID 요청 시 report가 null인지 확인한다. 집계 TXT에 사용자 ID·원문이 없는지 점검한다.
