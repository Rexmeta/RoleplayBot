---
name: UI localization audit
description: How to find untranslated text on screens and avoid stale or colliding translations
---
- Searching for raw Korean is not enough: some admin screens (billing, store) were hardcoded in English only. Audit both Korean literals and English JSX/toast/label literals, plus t() keys that exist only as inline default values.
- Module-level label tables must read translations through getters (or at render time); a plain i18n.t() at import freezes the language.
- liveAvatar.blockers is tested to contain only the start-refusal codes; put other blocker copy under a separate namespace.

**Why:** each of these caused a missed screen or a failing test during the admin-screen localization.
**How to apply:** any later i18n pass over screens or new label tables.
