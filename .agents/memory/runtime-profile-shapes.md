---
name: Runtime persona profile shapes
description: The stored per-run persona profile has two different shapes; read both when resolving persona fields
---
The run snapshot's stored persona profile is either a raw MBTI-like record (nested communication_patterns/background) or an already resolved flat profile (goals, personality, ...), depending on which path captured the run.

**Why:** Reading only the nested shape silently dropped captured goals and injected generic defaults into voice prompts.

**How to apply:** When adding or changing a persona field in the shared profile resolver, test it with a profile that was resolved once and then resolved again.
