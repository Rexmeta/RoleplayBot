---
name: Built-in culture profile localization
description: How built-in Culture Map text is shown in other languages and why stored data is not rewritten
---
Built-in Korean culture text (country, company, notes, source notes, notices) is translated at display time by exact match. Stored profiles, versions and Actor snapshots are not rewritten.

**Why:** existing databases are already seeded and seeding never overwrites; versioned snapshots must stay immutable.

**How to apply:** any change to built-in seed text needs a matching dictionary entry (the localization test fails otherwise). Keep edit forms bound to stored text, never to the localized copy, or a save overwrites the original.
