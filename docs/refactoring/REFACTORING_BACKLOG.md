# Refactoring backlog

## P0 / mandatory gates
- Run repository audit script on a full checkout; record LOC, exact duplicate groups, source hotspots.
- Run Knip and jscpd with dynamic imports, registries, scripts, migrations and external API consumers accounted for; dependency-cruiser for cycles; record false positives.
- Run npm ci, npm run check, npm test, npm run test:smoke, npm run build; capture initial route chunks, production dependency size, startup/RSS and session load metrics.
- Review backup.sql and public/uploads privately; if sensitive, rotate exposed credentials and plan history cleanup separately. Never expose contents in audit logs.
## P1 / candidates, not confirmed deletions
- Move test-only packages and types to devDependencies after usage audit; regenerate lockfile with npm, preserve security overrides and scripts/patch-picomatch.cjs.
- Replit plugins and Stripe sync: retain until actual development and billing contracts verified.
- Move generated media to object storage with URL migration and rollback; deduplicate only after reference verification.
## P2
- Split ScenarioManager, PersonaManager, system-admin, AgentKeyManager, EvaluationCriteriaManager and ChatWindow by actual responsibility. Profile route-level lazy loading and SDK imports.
## P3
- Compare Gemini/OpenAI/custom prompt, parser, validation and retry implementations; reuse existing helpers before extraction. Verify evaluation fidelity.
- Investigate routes/conversations, routes/agentApi, openapi/agentApi, migrate; do not delete migrations.
## P4
- Preserve .agents/memory/duplex-modernization-boundary.md, published runtime snapshots, ledger finality and durable feedback jobs. Legacy voice and ledger paths are explicitly required for existing runs until migration/rollback contracts are verified. No blanket legacy removal.
- Verify bounded queues/caches, reconnect timers, listeners, audio cleanup, idempotency, barge-in, provider completion, session pinning.
## P5
- Verify ContentX and AvatarRouter capabilities and contracts before removing local generation features.
## P6
- Build modular monolith with optional initialization; benchmark deployment footprint, cold start, idle/active RSS, p95 latency and token usage. No arbitrary microservice expansion.
## Merge gate
Every deletion must document path/symbol, call sites, dynamic/external references, replacement, risk, regression tests and rollback. Compare baseline and post-change metrics. No production data deletion, history rewrite or API break without separate approval. No test removal to meet LOC targets.
