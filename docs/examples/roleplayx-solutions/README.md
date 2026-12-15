# RoleplayX 솔루션 페이지 및 운영 연동 예제

마케팅 앱에 적용할 독립 예제입니다. 이 디렉터리는 RoleplayBot 앱에서 불러오지 않습니다. PR 병합만으로 사이트가 바뀌거나 데이터가 등록되지 않습니다.

## 적용

기존 RoleplayX-Web 프로젝트 루트에서 이 폴더의 install.mjs를 Node.js 20 이상으로 실행합니다. 첫 실행은 파일을 변경하지 않습니다. 기존 메뉴 키와 4개 언어, 삽입 지점을 대조합니다. 적용 시 페이지의 기존 실습 브리프 바로 앞에 세 구간을 추가합니다. 데모 요청과 승인된 시나리오 링크는 유지합니다.

```sh
node "$EXAMPLE_DIR/install.mjs"
node "$EXAMPLE_DIR/install.mjs" --apply
npm run check
npm run build:sites
node scripts/check-export.mjs
node scripts/check-locales.mjs
```

결과는 각 회차 20건의 가상 관찰 건수입니다. 예시에서 관찰 행동은 하나로 고정합니다. 실제 고객 성과나 제품의 예측값으로 사용하지 마세요. 공개 전 390px, 768px, 1440px에서 페이지 내 이동, 모바일 줄바꿈, 결과 표시, 기존 CTA를 점검합니다. 운영 데이터 전환 시 표본, 기간, 재시도 포함 조건을 함께 검토합니다.

## 운영 검증

비공개 RC2 폴더에서만 실행하세요. 검수용 조직과 카테고리를 지정하고 운영자 토큰은 로컬 비밀 저장소에서 ROLEPLAYX_OPERATOR_TOKEN으로 주입합니다. ROLEPLAYX_APP_URL은 검증된 HTTPS 앱 원점으로 설정합니다. 인증 정보나 원본 패키지, 요청 및 응답 파일은 커밋하지 않습니다.

```sh
node "$EXAMPLE_DIR/operate.mjs" check
node prepare.mjs requests targets.json
node "$EXAMPLE_DIR/operate.mjs" validate leadership-development
```

검수 앱 주소와 대상 조직 확인 후에만 ROLEPLAYX_CONFIRMED_ORIGIN을 동일한 원점으로 별도 지정합니다. import 명령은 명시한 키만 서버에서 전부 검증한 뒤 순차 등록합니다. 여러 요청은 단일 트랜잭션이 아닙니다. 실패 시 서버의 등록 상태와 기존 영수증을 대조하고 누락된 키만 재개합니다.

```sh
node "$EXAMPLE_DIR/operate.mjs" import leadership-development
```

조직 학습자와 미배정 계정을 구분해 로그인 복귀, 권한, 실제 음성, 중단과 재개, 평가 결과를 확인합니다. 통과한 언어만 manifest.json의 approvedLocales에 추가합니다. 검수 전에는 공개 설정을 유지 보류합니다.

```sh
node prepare.mjs mapping
# 적용할 승인 목록을 검토하고 앱의 ROLEPLAYX_SOLUTION_APPROVALS에 반영한 뒤 실행합니다.
node "$EXAMPLE_DIR/operate.mjs" catalog
```

승인 항목이 하나도 없으면 종료 코드 2를 반환합니다. 사이트와 앱의 배포는 별도입니다.
