# P0 Static Analysis & Runtime Baseline Audit — 2026-12-16

Base commit: `d9122918e0e4ef56eccbb4b6c904a5392ddd5d31` (merge of PR #38 `refactor/p0-lightweight-audit`)
Branch: `refactor/p0-p6-execution`

---

## 1. Repository & Build Baseline

| Metric | Baseline Value |
|---|---|
| Tracked files (`refactor-audit.mjs`) | 1,184 files / 107,631,602 bytes |
| Application source (`client/src`, `server`, `shared`, excl. tests) | 577 files / 7,334,515 bytes (167,866 lines) |
| Tracked images | 124 files / 84,204,256 bytes (78.24%) |
| `node_modules` size | 743 MB |
| `npm run check` (`tsc`) | PASS (0 errors) |
| Client main bundle (`dist/public/assets/index-*.js`) | **4,630.79 kB** (gzip **1,199.56 kB**) |
| Client CSS (`dist/public/assets/index-*.css`) | 208.39 kB (gzip 33.95 kB) |
| Client lazy chunks | `VideoAvatarRenderer` (10.68 kB), `html2pdf` (934.23 kB) — **no route-level code splitting** |
| Server bundle (`dist/index.js`) | 3.0 MB |
| Dev server `/api/health` memory (idle) | RSS 296 MB, heapUsed 107 MB, heapTotal 119 MB, external 15 MB |

---

## 2. Static Analysis: Circular Dependencies (TypeScript AST / Tarjan SCC across 577 modules)

### 2.1 Runtime Circular Dependency #1 — `conversationLedger` (3 modules)
- `server/services/conversationLedger/service.ts:12` -> `server/services/conversationLedger/feedbackBinding.ts`
- `server/services/conversationLedger/feedbackBinding.ts:7` -> `server/services/conversationLedger/transcript.ts`
- `server/services/conversationLedger/transcript.ts:7` -> `server/services/conversationLedger/service.ts`

### 2.2 Runtime Circular Dependency #2 — Server Core Hub (44 modules)
Root back-edges pulling `storage.ts` and `auth.ts` into a 44-module runtime cycle:
1. `server/storage/conversations.ts:118` -> `server/services/voice/recognitionEvidence.ts` -> `server/services/realtimeVoiceService.ts:35` -> `server/storage.ts`
2. `server/auth.ts:8` -> `server/routes/integrationDevelopers.ts:10` -> `server/storage.ts`
3. `server/services/feedbackGenerationService.ts:8` -> `server/services/lms/lmsLaunchSession.ts:6` -> `server/auth.ts`
4. `server/services/voice/recognitionEvidence.ts:145` -> `server/services/realtimeVoiceService.ts` (dynamic/runtime import)

### 2.3 Type-Only Circular Dependency (2 modules)
- `server/utils/globalMBTICache.ts` <-> `server/utils/mbtiLoader.ts`

---

## 3. Static Analysis: Code Duplication (`jscpd`, min 15 lines / 70 tokens)

- **Total**: 123 clones, 3,616 duplicated lines (2.15% of 167,866 lines across 563 sources)
- **Top verified duplication hotspots (file:line)**:
  1. `server/openapi/agentApi.ts`: repeated error/response blocks at `3085-3159 <-> 3563-3637` (75L), `2856-2920 <-> 2926-2990` (65L), `3095-3159 <-> 3761-3825` (65L), `3096-3159 <-> 3494-3557` (64L), `2151-2205 <-> 2211-2265 / 2618-2672` (55L each), plus 10+ 40-55L clones.
  2. `client/src/components/admin/PersonaManager.tsx:141-208 <-> 242-309` (68L, 263 tokens) — duplicated persona form/interface fields.
  3. `server/routes/agentApi.ts:1009-1062 <-> 1178-1239` (54L, 307 tokens) — duplicated session message / streaming setup.
  4. `server/routes/routerHelpers.ts:788-841 <-> 996-1049` (54L, 535 tokens) — duplicated feedback/evaluation helper block.
  5. `client/src/components/AISpeechParticleLayer.tsx:9-59 <-> client/src/components/UserSpeechParticleLayer.tsx:9-59` (51L, 291 tokens) — duplicated particle canvas engine.
  6. `client/src/pages/home.tsx:812-854 <-> 907-949` (43L, 228 tokens) — duplicated scenario card rendering block.

---

## 4. Static Analysis: Knip Findings (Workspace only, `.local/**` excluded)

- **Unused files**: 0 (all files reachable from configured entry points)
- **Unused exports**: 166 exports, 94 types (includes test-only exports, shadcn UI primitives, and shared schema helpers — each requires call-site verification before removal)
- **Candidate unused `dependencies` (44) & `devDependencies` (5)**:
  - **Test/type packages misplaced in `dependencies` (P1 priority — move to `devDependencies`)**:
    `@testing-library/dom`, `@testing-library/react`, `@testing-library/user-event`, `@vitest/coverage-v8`, `cross-env`, `happy-dom`, `supertest`, `vitest`, `@types/bcryptjs`, `@types/cookie-parser`, `@types/ioredis`, `@types/jsonwebtoken`, `@types/memoizee`, `@types/multer`, `@types/pg`, `@types/sharp`, `@types/supertest`, `@types/swagger-ui-express`, `@types/uuid`
  - **False positives / must-retain**:
    - `picomatch`: patched by `scripts/patch-picomatch.cjs` (`postinstall`)
    - `stripe-replit-sync`, `@replit/vite-plugin-*`: retain per backlog until billing/dev contracts verified
    - `@jridgewell/trace-mapping`, `brace-expansion`, `minimatch`, `path-to-regexp`, `rollup`, `jws`: transitive/security pin candidates — verify before touching
  - **High-confidence unused UI/legacy package candidates** (verify with `rg` across entire repo before removing):
    `@uppy/aws-s3`, `@uppy/dashboard`, `@uppy/react`, `connect-pg-simple`, `express-session`, `memorystore`, `openid-client`, `passport`, `passport-local`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-resizable-panels`, `vaul`, `next-themes`, `tw-animate-css`, `@tailwindcss/vite`, `@types/connect-pg-simple`, `@types/express-session`, `@types/passport`, `@types/passport-local`

---

## 5. Private Security Review Note (`backup.sql`, `public/uploads`)

- `backup.sql` (3,004,655 bytes) and `public/uploads` are tracked in Git. Per P0 rules, contents are NOT printed here; credential rotation and Git history cleanup must be handled separately with explicit owner approval.

---

## 6. Post-Refactoring Verification & Before/After Metrics (P1–P6)

| Metric | Baseline (P0) | After (P1–P6) | Delta |
|---|---:|---:|---:|
| Client initial JS bundle (`dist/public/assets/index-*.js`) | 4,630.79 kB (gzip 1,199.56 kB) | **607.68 kB (gzip 197.63 kB)** | **-86.9% raw / -83.5% gzip** |
| `node_modules` footprint | 743 MB | **610 MB** | **-133 MB (-17.9%)** |
| Production `dependencies` count | 122 | **83** (18 test/type moved to `devDependencies`, 21 verified unused removed) | **-39 prod deps (-79 total pkgs)** |
| `jscpd` clones / duplicated lines | 123 clones / 3,616 lines (2.15%) | **117 clones / 3,383 lines (2.02%)** | **-6 clones / -233 lines** |
| Vite production build time | 9.46 s | **6.61 s** | **-30.1%** |
| `npm run check` (`tsc`) | PASS | **PASS** | 0 errors |
| Targeted regression suites (P3 + P4/P5/P6) | — | **13 files, 404 tests PASS** | 0 regressions |

### Preserved Contracts & Deferred Items (No Unverified Deletions)
- **P4 (Duplex / Conversation Ledger / Published Runtime Snapshots / Durable Feedback)**: All legacy voice, ledger, and snapshot paths preserved intact; 325/325 preservation tests pass.
- **P5 (ContentX / AvatarRouter)**: Local generation features retained pending separate external contract verification.
- **P6 (Modular Monolith / Operational Footprint)**: Route-level lazy loading + production dependency slimming + `SpeechParticleLayer` idle-RAF pause landed; remaining giant admin file splits (`ScenarioManager`, `PersonaManager`, `system-admin`, `openapi/agentApi`) and `conversationLedger` / `storage->recognitionEvidence` cycle decoupling queued as incremental follow-up commits.

