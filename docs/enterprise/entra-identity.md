# P0-E · Microsoft Entra ID와 교육 대상자 연동

## 적용 조건

한 배포에서 한 Entra 테넌트와 한 학습 조직을 연결한다. 조직에 속한 계정의 로컬 로그인, 자체 가입과 일반 JWT 인증을 차단한다. Entra에서는 SCIM으로 미리 등록한 일반 학습자만 로그인한다. 관리자 권한을 외부 속성으로 부여하지 않는다.

**기존 관리자도 대상 조직 소속이면 로그인이 차단된다.** 활성화 전에 다른 소속의 관리 계정을 준비하고 운영할 조직을 assignedOrganizationId에 지정한다. 카테고리 제한이 있는 운영자는 전체 명단에 접근할 수 없다. 기존 계정과의 자동 병합은 지원하지 않는다. 우선 별도 테스트 조직과 신규 계정으로 검증한다.

## 배포와 설정

1. PostgreSQL 백업 후 migrations/20261218_enterprise_identity.sql을 적용한다. 사용자 상태 변경 시 기업 세션을 무효화하는 트리거가 포함된다. 웹 서버의 모든 인스턴스에 동일한 설정을 배포한다.
2. Entra 앱의 웹 리디렉션 URI를 https://training.example.org/api/enterprise/callback 형식으로 등록한다. 실제 서비스의 HTTPS 호스트를 사용한다. 로그인 경로는 /api/enterprise/start 이다.
3. Secret Manager에서 ENTERPRISE_IDENTITY 환경 변수에 다음 형식의 JSON을 주입한다. org는 로컬 조직 ID, tenant와 client는 각각 Entra 디렉터리 ID와 애플리케이션 ID다. origin에는 경로나 마지막 슬래시를 넣지 않는다. scimToken은 32바이트 이상의 난수로 만든 패딩 없는 base64url 문자열을 사용한다. 예시 값은 모두 교체한다.

```json
{
  "org": "LOCAL_ORGANIZATION_ID",
  "tenant": "TENANT_UUID",
  "client": "APPLICATION_UUID",
  "secret": "CLIENT_SECRET_VALUE",
  "origin": "https://training.example.org",
  "scimToken": "REPLACE_WITH_A_RANDOM_BASE64URL_SECRET_OF_AT_LEAST_43_CHARACTERS"
}
```

4. 프로비저닝 기본 주소는 https://training.example.org/api/enterprise/scim/v2 이다. 별도 Bearer 토큰으로 scimToken을 사용한다. 그룹 동기화를 끄고 사용자 매핑을 아래 범위로 제한한다.

| SCIM 필드 | 매핑 |
| --- | --- |
| externalId | Entra objectId. 생성 후 변경 불가. ID 토큰의 oid와 일치해야 함 |
| userName | 이메일 형식의 고유 로그인명 |
| displayName | 성명 |
| active | 활성 여부. 생성과 전체 교체 시 JSON boolean 필수 |
| title | 직급 |
| userType | 이 배포에서 직무로 사용 |
| urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:department | 부서 |

Users 생성·조회·교체·부분 수정·비활성화를 지원한다. 단일 eq 필터는 userName, externalId, id에 적용한다. 페이지당 최대 100건이다. DELETE는 학습 이력 보전을 위해 비활성화로 처리하며 물리적으로 삭제하지 않는다. 중복 계정은 409로 거부한다. 기존 사용자 연결, 그룹, 다중값 속성 변경, 여러 테넌트 및 완전한 SCIM 호환성은 제공 범위에 포함되지 않는다.

## 운영 확인

- 미배정 계정은 로그인에 실패해야 한다. 배정 후 로그인하여 인증 코드 교환, 서명·발급자·대상 앱·nonce 검증 및 세션 발급을 확인한다. 리버스 프록시에서 callback 쿼리 문자열과 SCIM 요청 본문, 쿠키와 Authorization 헤더를 로그에서 제외한다.
- 세션은 8시간이며 브라우저에 Secure·HttpOnly 쿠키로 저장한다. 상태 변경 요청은 설정된 origin에서 보내야 한다. 앱 로그아웃은 해당 앱 세션만 종료한다. 기업 세션에는 실시간 음성 토큰을 발급하지 않는다.
- 관리자 대시보드의 참석자 탭에서 기업 교육 대상자를 열고 부서, 직급, 직무를 정확히 입력한다. 활성 학습자만 25명씩 조회한다. 조회 기능이며 과정 배정은 별도다.
- SCIM 수정 시마다 기존 세션을 폐기한다. 활성 상태를 false로 변경하고 이전 쿠키로 /api/auth/user 요청이 거절되는지 확인한다. 재활성화 후에도 새 로그인이 필요하다. 조직 간 전보는 원래 조직의 계정을 먼저 비활성화하고 별도 배포에서 다시 배정한다. Entra 변경이 서버에 전달되기 전에는 동기화 지연이 존재한다.
- 운영 로그에서 identity 영역의 상태 코드, 해시 처리한 조직·대상 식별자, 활성 여부를 확인한다. 프로비저닝 토큰을 교체할 때 서버와 Entra의 설정을 함께 변경한다.
- 설정이 없으면 기본 로그인으로 동작한다. 장애 대응 시 설정을 단순 제거하면 관리 조직의 기존 로컬 로그인이 다시 허용될 수 있다. 조직 접근 제한을 유지한 채 검증된 이전 리비전으로 복구한다.

[Microsoft OIDC 문서](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc) · [Microsoft SCIM 프로비저닝 문서](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups)
