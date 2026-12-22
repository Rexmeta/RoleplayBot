---
name: UI localization audit
description: How to find untranslated text on screens and avoid stale or colliding translations
---
- Searching for raw Korean is not enough: some admin screens (billing, store) were hardcoded in English only. Audit both Korean literals and English JSX/toast/label literals, plus t() keys that exist only as inline default values.
- Module-level label tables must read translations through getters (or at render time); a plain i18n.t() at import freezes the language.
- liveAvatar.blockers is tested to contain only the start-refusal codes; put other blocker copy under a separate namespace.

**Why:** each of these caused a missed screen or a failing test during the admin-screen localization.
**How to apply:** any later i18n pass over screens or new label tables.

## 조직·카테고리 이름 번역
원문 이름·설명은 레코드 본체에 두고 번역은 `?lang=` 요청 때만 덮어쓴다. 편집 폼은 번역된 값이 아니라 원문(base 값)을 채운다.
**Why:** 번역 화면에서 저장하면 원문이 번역문으로 덮어써진다.

영어 화면 렌더링 테스트는 `beforeEach`에서 언어를 바꿔야 한다. 공용 테스트 setup이 매 테스트 전에 ko로 되돌린다.
