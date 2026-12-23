> **Maintenance reminder** — when you add a new database table, schema module,
> or major feature, update the relevant section(s) below.  A test in
> `tests/readmeSyncCheck.test.ts` will fail in CI if any table name or schema
> module file is missing from this file, so you'll be reminded automatically.

# Overview

This project is an AI-powered role-playing training system designed to enhance communication skills for new employees. It uses interactive conversations with AI personas across various workplace scenarios, offering 10-turn dialogues, real-time emotion analysis, and detailed AI-generated feedback. The system supports text, text-to-speech (TTS), and real-time voice conversation modes. The business vision is to provide a scalable and effective tool for professional development, leveraging AI for personalized communication coaching.

# User Preferences

Preferred communication style: Simple, everyday language.

# System Architecture

## Frontend
- **Framework**: React with TypeScript (Vite)
- **UI**: Radix UI with shadcn/ui, Tailwind CSS
- **Routing**: Wouter
- **State Management**: TanStack React Query
- **Forms**: React Hook Form with Zod validation
- **Internationalization**: i18next (`react-i18next`) with `i18next-browser-languagedetector`; supports Korean, English, Japanese, and Chinese (`client/src/lib/i18n.ts`)
- **Conversation Modes**: Text Input, Text-to-Speech (TTS) via ElevenLabs API, and Real-time Voice via Gemini Live API (default) or OpenAI Realtime API (GPT-4o) with full-duplex communication and barge-in support. The active realtime model is configurable via system settings (`ai / model_realtime`). Voice sessions include resilience features like auto-reconnect and context recovery.

## Backend
- **Runtime**: Node.js with Express.js
- **Language**: TypeScript (ES modules)
- **API Design**: RESTful for conversations and feedback, WebSocket for real-time voice. Routes are modularized in `server/routes/`.
- **Authentication**: JWT (JSON Web Tokens) with session management via `sessions` table (PostgreSQL-backed).
- **Authorization**: Resource ownership verification and role-based access control (`admin`, `operator`, `user`). System-admin level checks via `isSystemAdmin` middleware.
- **Security**: JWT_SECRET enforcement, CSRF protection, API key logging prevention, Redis-based login rate limiting (with in-memory fallback when Redis is unavailable), strong password policies, and file upload authentication with path traversal prevention.
- **Enterprise B2B Agent API**: Bearer API-key-authenticated routes at `/api/v1/agent/`. OpenAPI/Swagger docs at `/api/v1/agent/docs` (Swagger UI) and `/api/v1/agent/openapi.json` (dynamic spec). Spec definition in `server/openapi/agentApi.ts`.
- **ContentX publishing boundary**: Authenticated operator/admin routes at `/api/content/import/validate` and `/api/content/import` validate and atomically import immutable `AssessmentScenarioPackage v1` content into the existing scenario registry. Contract/adapter: `shared/schema/contentx.ts`, `shared/contentxAdapter.ts`; routes/persistence: `server/routes/contentImports.ts`, `server/storage/contentxImports.ts`; guide: `docs/integrations/contentx-roleplayx.md`.
- **Payments**: Stripe client (`server/stripeClient.ts`) and webhook handlers (`server/webhookHandlers.ts`) for subscription lifecycle events.
- **Health Checks**: `/_ah/health` (liveness, always 200), `/_ah/ready` (readiness, 503 until app is fully initialized), `/_ah/debug` (diagnostic info, enabled when `DEBUG_ENDPOINT_ENABLED=true` env var is set). Server binds to `0.0.0.0` and registers health endpoints before all route initialization.
- **Application Health API**: `/api/health` returns memory usage, uptime, and realtime voice session counts.
- **Voice Audio Settings**: `/api/settings/voice-audio` exposes configurable AGC parameters (target RMS, min/max gain, attack/release coefficients), seeded from `system_settings` on first access. Real-time voice also offers browser-supported output-device selection with persisted preference, safe default fallback, and clear mobile OS-routing guidance when the browser cannot force a route. Microphone (input-device) selection is also available: persisted choice applied via `deviceId: { exact }` (no silent wrong-mic fallback), live mid-conversation swap that keeps the audio graph wired, and automatic default-mic fallback with a user-visible message when the chosen device disappears.
- **Optional Live Avatars**: Default-OFF AvatarRouter adapter with administrator diagnostics, separately saved scenario permissions, and chat-menu opt-in controls. New Tavus/Anam native sessions share API 0.9 context input, the hosted managed client, provisional captions and final-transcript import into existing history/durable feedback. Provider SDKs and normalization belong to AvatarRouter, not this app. Existing Daily sessions retain a legacy recovery path. Anam context requires immutable run snapshots. Ownership, source/project/session/revision checks, uncertain-create fencing and verified cleanup remain enforced. Never run paid tests or media transfers automatically. Local/mock checks do not certify actual calls. See `docs/avatarrouter-unified-integration.md`.
- **AvatarRouter Connection**: API 0.4 defaults to server-only `AVATAR_ROUTER_BASE_URL` + `AVATAR_ROUTER_API_KEY` with an admin-triggered free `/auth/check`. Project keys do not prove local tenant isolation or enable live sessions. RS256 issuer/JWKS delegation remains optional under advanced settings, not a prerequisite.
- **Free Avatar Preflight**: Admin-triggered `/api/live-avatar/runtime/preflight` reads official project authentication, custom Tavus catalog and capacity only; no sessions, media transfer or reconciliation writes. Diagnostic candidates never activate personas; existing learner gates remain closed. See `docs/live-avatar-integration.md` for approval boundaries and outstanding checks.

## Data Storage
- **Persona seed live drafts**: `mbti_personas.live_avatar_seed` persists project/image-version metadata only. Explicit seed registration reads the saved base image from existing storage; editor entry and persona save do not send media or create paid resources. Seed candidates and save/runtime checks use AvatarRouter `live-options`; unvalidated candidates stay drafts. Existing Gemini and scenario policy gates are unchanged. See `docs/persona-seed-live.md`.
- **ORM**: Drizzle ORM (PostgreSQL dialect). Schema is split into domain modules under `shared/schema/`.
- **Database**: PostgreSQL (Neon serverless).
- **Schema modules**:
  - `users.ts` — `companies`, `organizations`, `categories`, `users`, `operator_assignments`, `user_bookmarks`
  - `conversations.ts` — `conversations`, `persona_runs`, `simulation_events`, `chat_messages`, `voice_utterances`
  - `conversationLedger.ts` — `conversation_ledger_runs`, `conversation_ledger_utterances`, `conversation_ledger_events`, `conversation_ledger_snapshots`, `conversation_ledger_reports` (default-off rollout; existing sessions are never enrolled or migrated automatically; see `docs/conversation-ledger.md`)
  - `scenarios.ts` — `scenarios`, `scenario_versions`, `scenario_runs`, `scenario_overrides`
  - `personas.ts` — `mbti_personas`, `user_personas`, `user_persona_likes`, `persona_user_scenes`, `organization_persona_image_settings`, `company_persona_image_settings`
  - `cultureMap.ts` — `culture_profiles`, `culture_profile_versions` (independent custom profiles and 47 explicitly unvalidated RoleplayX editorial country baselines; immutable Actor snapshots; no official Erin Meyer score claims)
  - `personaAvatar.ts` — `persona_avatar_assets`, `persona_avatar_bindings` (tenant-scoped provider asset reuse, versioned persona links, and unverified-by-default image-rights review)
  - `feedback.ts` — `feedbacks`, `evaluation_criteria_sets`, `evaluation_dimensions`, `few_shot_examples`, `criteria_set_few_shot_examples`
  - `analytics.ts` — `ai_usage_logs`, `hr_benchmark_targets`
  - `billing.ts` — `plans`, `subscriptions`
  - `store.ts` — `store_packs`, `store_entitlements`, `store_entitlement_audit_log`
  - `contentx.ts` — versioned ContentX assessment-scenario package validation contract
  - `coach.ts` — `coach_attempts`, `coach_tasks` (practice attempts and follow-up tasks)
  - `coachGateway.ts` — `coach_gateway_usage` (organization AI gateway usage records)
  - `competency.ts` — `competency_versions` (approved organization competency models)
  - `review.ts` — `assessment_reviewers` (time-limited reviewer assignments). Calibration, privacy, enterprise-identity and HRD-impact tables are defined only in the dated `migrations/2026*.sql` files, which must be applied to each database; see `docs/enterprise/`.
  - `agentApi.ts` — `agent_api_keys`, `agent_key_scenarios`, `agent_sessions`, `agent_play_links`, `agent_idempotency_keys`, `agent_usage_daily`, `agent_key_alerts`, `audit_logs`, `agent_webhooks`, `agent_webhook_deliveries`
  - `integrationDevelopers.ts` — `integration_developers` (self-service external-service developer accounts; admin approval and scenario allowlist before key issuance)
  - `lms.ts` — `lms_lti_platforms`, `lms_lti_keys`, `lms_lti_nonces`, `lms_scorm_packages`, `lms_launches` (LTI 1.3 OIDC/JWKS/AGS grade passback & SCORM 1.2/2004 package export and real-time completion/score tracking)
  - `i18n.ts` — `supported_languages`, `scenario_translations`, `persona_translations`, `category_translations`, `organization_translations`, `evaluation_criteria_set_translations`, `evaluation_dimension_translations`
  - `settings.ts` — `system_settings`
  - `sessions.ts` — `sessions` (JWT session store)
  - `announcements.ts` — `announcements`, `announcement_reads` (system-admin notices under the sidebar notification icon, read state per user; managed in `/system-admin`, routes at `/api/announcements`)
- **Scenario Soft Delete**: Scenarios use soft deletion (`is_deleted` flag) to preserve historical data while blocking new interactions.

## Media Storage (Object Storage)
- **Architecture**: Database stores object storage keys; frontend utility `toMediaUrl()` converts keys to `/objects?key=...` serving URLs. Backend endpoints serve files directly from Replit Object Storage (GCS and Cloud Run support retired).
- **Path Normalization**: Object paths are automatically normalized by stripping query strings and legacy prefixes.
- **Administrator media archive**: System administrators can download image and video files from the configured public and private Object Storage paths as a ZIP; other file types are excluded.

## Features
- **Organization scenario overrides**: Administrator editing and delegated-operator read-only inspection use strict shared validation, intersection filters and effective-weight previews. New web/API runs freeze organization instructions, provenance and actual rubric weights in existing run JSON snapshots; later dialogue/reconnect/feedback never reload current overrides. See `docs/organization-overrides.md`.
- **Comprehensive Persona Reflection**: AI conversations accurately reflect detailed persona definitions including MBTI traits, communication style, motivations, fears, and scenario-specific data.
- **Persona image templates**: Language/region image sets and custom portraits can be configured at company scope and inherited by child organizations; organization-specific values take precedence. English portraits use a U.S.-based diversity profile and remain separate from Korean images.
- **4-Level Difficulty System**: Influences AI responses across all conversation modes.
- **Analytics and Reporting**: Comprehensive user conversation history analytics, including scores, category breakdowns, growth tracking, and pattern recognition, using a research-based 5-point scoring system.
- **HR Analytics**: Aggregate workforce communication metrics, benchmark targets (`hr_benchmark_targets`), and group comparison reports at `/analytics/hr`.
- **Automatic Score Adjustments**: Feedback system applies score adjustments based on non-verbal expressions, barge-in analysis, and scenario context.
- **Real-time Emotion Analysis**: AI characters display emotions visually.
- **Role-Based Access Control**: `admin`, `operator`, `user` roles with distinct permissions.
- **Category System**: Scenarios organized by categories with operator assignments.
- **System Settings Management**: Configurable system parameters, including per-feature AI model selection. Managed via `/system-admin`.
- **Production Database Backup**: System administrators can create and download a compressed PostgreSQL custom-format backup from the configured production database. Object Storage media is not included; treat the file as sensitive data.
- **AI Usage Tracking**: Logs AI API usage for cost analysis (`ai_usage_logs`).
- **Configurable Difficulty Settings**: Editable difficulty levels via operator dashboard.
- **Intro Video Generation**: Integration with Gemini Veo 3.1 API for scenario intro videos.
- **Multilingual Translation System**: Comprehensive translation management with AI-powered translation generation, manual editing workflow, and support for multiple languages (Korean, English, Japanese, Chinese) via i18n schema tables and i18next on the frontend.
- **Subscription & Token Quota System**: `plans` and `subscriptions` tables with per-cycle token quota enforcement. Token quota is checked before starting real-time voice sessions and at the API level.
- **Store**: Scenario and content packs purchasable at `/store` (`store_packs`, `store_entitlements` tables).
- **Persona Discovery**: Browse and explore AI personas at `/persona` (admin-only).
- **PersonaX Free Chat**: Messenger-style 3-column UI at `/free-chat`. Users create, manage, and share custom AI personas (stored in `user_personas` DB table). Features: public/private toggle, like system (`user_persona_likes` table), chat count tracking, persona editor modal, and MBTI persona tab. Sentinel `__user_persona__:<id>` distinguishes user-created persona chats from MBTI-based free chats in the AI message handler. Text and voice prompts come from one builder (`server/services/personaX/personaXPrompt.ts`) with the same language lock, difficulty and scene; organization overrides, culture maps and evaluation/simulation never apply. Shared vs independent layers: `docs/personax-roleplay-boundary.md`.
- **NPC Simulation Engine**: Server-authoritative simulation state with per-turn Zod-validated deltas, incident cooldowns, and real-time SimulationPanel UI. Text/TTS mode uses synchronous fast-eval: `simulationState` is returned directly in the POST /messages HTTP response. Voice mode uses WebSocket `simulation_update` events. State persists in `persona_runs.simulation_state` JSONB with `simulation_events` audit log.
- **ContentX Assessment Publishing**: One-way ContentX package import reuses the existing Scenario, persona, evaluation, and feedback runtime. Imports preserve tenant-scoped source identity and create published snapshots containing evaluation criteria and persona runtime profiles; existing runs remain bound to their historical version.

# External Dependencies

## Third-party Services
- **Google Gemini API**: Gemini 2.5 Flash/Pro for AI conversations, feedback, strategy, scenario generation, and emotion analysis; Gemini Veo 3.1 for intro video generation.
- **OpenAI API**: GPT-4o via OpenAI Realtime API for real-time voice conversations (WebSocket at `/api/realtime-voice`).
- **ElevenLabs API**: Text-to-speech synthesis.
- **Stripe**: Payment processing and subscription webhook handling (`server/stripeClient.ts`, `server/webhookHandlers.ts`).
- **Redis**: Rate limiting for login endpoints (optional; falls back to in-memory store when unavailable).
- **Neon Database**: Serverless PostgreSQL hosting.

## Key Libraries and Frameworks
- **React Ecosystem**: React 18, React Query, React Hook Form, Wouter.
- **UI Components**: Radix UI (shadcn/ui).
- **Internationalization**: i18next, react-i18next, i18next-browser-languagedetector.
- **Database**: Drizzle ORM.
- **Validation**: Zod.
- **API Docs**: swagger-ui-express, OpenAPI 3.x spec.
- **Development Tools**: Vite, TypeScript, Tailwind CSS.
- **Testing**: Vitest with happy-dom for client hook tests. ~1,727 tests across 73 test files.

## Testing

### Test execution commands

| Command | What it runs | When to use |
|---|---|---|
| `npm test` | Full deterministic suite (73 files, ~1,727 tests) | Default — everyday development and CI |
| `npm run test:server` | Server tests only (`tests/server/`) | After backend-only changes |
| `npm run test:client` | Client tests only (`tests/client/`) | After frontend-only changes |
| `npm run check` | TypeScript type-check only (no tests) | Before merge when types changed |
| `npm run validate:scenarios` | JSON scenario validation | After editing scenario data files |
| `npm run test:smoke` | External API smoke tests (`*.smoke.test.ts`) | Release / manual verification only — requires live API keys |

Full regression and smoke tests are intentionally kept separate from the default run. Smoke tests hit the real Veo / Gemini APIs and are skipped automatically when `GEMINI_API_KEY` is absent.

### Test ownership boundaries

Each area owns its details; cross-area tests confirm the wiring only:

- **`simulationEngine.test.ts`** — owns delta application, clamping, accumulation, stage rules, score carry-forward
- **`simulationToolHandler.test.ts`** — owns tool arg validation, per-call clamping, per-turn cap, stage/incident rules
- **`voice/voiceNpcAffectiveState.test.ts`** — confirms voice↔engine integration boundary (patch format, cross-source accumulation, analyzer no-side-effects)
- **`agentApiKeyMiddleware.test.ts`** — owns full auth failure matrix (HMAC, revoked, expired, IP allowlist, scope)
- **`agentApi.test.ts`** — confirms middleware is wired; owns route logic (scenarios, sessions, messages, idempotency)
- **`agentApiStreaming.test.ts`** — owns SSE event contract (delta/done/error, chat persistence, usage accumulation)

### Test file inventory

Test files are organized under `tests/server/`, `tests/client/`, and `tests/` (root-level):

**Server tests (`tests/server/`):**
- `geminiMessageHandler.test.ts` — goAway handling, sessionResumption, audio routing, barge-in suppression, inputTranscription accumulation, turnComplete lifecycle, modelTurn thinking-text detection, outputTranscription filtering
- `geminiReconnector.test.ts` — normal close cleanup, unexpected close reconnection, exponential backoff, session context restoration, max-attempts failure, client-disconnect cancellation
- `agentApi.test.ts` — Agent API route integration (auth wiring, scenarios, sessions, messages, idempotency)
- `agentApiKey.test.ts` — API key creation, hashing, validation
- `agentApiKeyMiddleware.test.ts` — Bearer auth middleware (full failure matrix, HMAC, revoked/expired/IP/scope)
- `agentApiStreaming.test.ts` — SSE streaming contract (delta/done/error events, chat persistence, usage accumulation)
- `agentApiUsage.test.ts` — Usage tracking and daily aggregation
- `clientMessageHandler.test.ts` — Client WebSocket message handling
- `evaluateUserResponse.test.ts` — Simulation evaluation harness
- `evaluationCriteriaApproval.test.ts` — Evaluation criteria approval workflow
- `evaluationEngine.test.ts` — Scoring engine logic
- `evidenceScoreCap.test.ts` — Score capping rules
- `fileManagerXss.test.ts` — XSS prevention in file manager
- `forbiddenApiEndpoints.test.ts` — Auth enforcement on protected routes
- `gcsStorageFallback.test.ts` — GCS / object storage fallback behavior
- `geminiToolValidation.test.ts` — Gemini tool-call schema validation
- `htmlEscape.test.ts` — HTML escaping utility
- `imageGenerationXss.test.ts` — XSS prevention in image generation
- `incrementUsageDaily.test.ts` — Daily usage counter increment logic
- `memStorage.test.ts` — In-memory storage domain coverage
- `metricSnapshot.test.ts` — Metric snapshot computation
- `personaAvatarManifest.test.ts` — Stable seed-image resolution, manifest hashing, rights blockers, and source-image versioning
- `optimizedGeminiProvider.test.ts` — Gemini AI provider optimizations
- `realtimeVoiceService.test.ts` — Realtime voice service session lifecycle
- `scenarioValidator.test.ts` — Scenario data validation
- `simulationEngine.test.ts` — Core simulation engine (delta, clamping, accumulation, stage rules, scoring)
- `simulationRules.test.ts` — Simulation rule evaluation
- `simulationToolHandler.test.ts` — Simulation Gemini tool handler (arg validation, per-call cap, boundary clamping)
- `textFilter.test.ts` — Thinking-tag text filter
- `benchmarkGroups.test.ts` — HR benchmark group logic
- `setFewShotExampleFlow.test.ts` — Set-level few-shot example CRUD, from-feedback import, infer-dimension-criteria parsing
- `simulation/voiceNpcAffectiveState.test.ts` — Voice↔engine integration boundary (patch format, cross-source accumulation, analyzer isolation)

**Client tests (`tests/client/`):**
- `useAudioPlayback.test.ts` — Initial state, stopPlayback barge-in, playAudioDelta gating, PCM16 decoding math, AnalyserNode/GainNode lifecycle
- `useVoiceActivityDetection.test.ts` — RMS computation, barge-in trigger timing, expectedTurnSeq increment, WebSocket cancel message, double-trigger prevention, auto-reset on silence
- `useChatSession.test.ts` — Chat session hook state management
- `computeMessagePersonaLabels.test.ts` — Message persona label assignment
- `generatePrintableContent.test.ts` — Printable content generation
- `personaSwitchAvatar.test.ts` — Persona avatar switching logic
- `videoIntroSources.test.ts` — Intro video source resolution

Client test files run under `happy-dom`; server tests run in Node. Setup file: `tests/setup.ts`.

## Real-time Voice Module Architecture

The real-time voice system supports both Gemini Live API (default) and OpenAI Realtime API (GPT-4o), selectable via system settings. It is split into focused sub-modules for maintainability. WebSocket endpoint: `/api/realtime-voice`.

### Server-side (`server/services/voice/`)
- `types.ts` — Shared TypeScript types and constants (VoiceSession, event types, timeouts)
- `textFilter.ts` — Utility to strip thinking-mode tags from streamed text
- `prompts/languageInstructions.ts` — Multilingual language instructions and prohibition strings
- `prompts/sectionText.ts` — Prompt section templates for scenario/persona context
- `systemPromptBuilder.ts` — Assembles the full system instruction prompt from sub-modules
- `emotionAnalyzer.ts` — Standalone emotion analysis function using Gemini
- `openaiRealtimeAdapter.ts` — Handles all incoming OpenAI Realtime WebSocket events (audio routing, transcription, emotion analysis, barge-in)
- `openaiReconnector.ts` — Manages OpenAI session close and proactive reconnection logic (exponential backoff, fatal code detection)
- `clientMessageHandler.ts` — Handles all incoming client WebSocket messages
- `sessionManager.ts` — Session lifecycle helpers: cleanup scheduler, usage tracking, status reporting
- `geminiMessageHandler.ts` — Gemini Live message handler
- `geminiReconnector.ts` — Gemini Live session reconnection logic

**Orchestrator** (`server/services/`):
- `realtimeVoiceService.ts` — Slim orchestrator wiring all voice sub-modules; selects Gemini Live or OpenAI Realtime based on `model_realtime` system setting

### Client-side (`client/src/hooks/`)
- `useAudioPlayback.ts` — AudioContext management, PCM16 decoding, scheduling, analyser, amplitude tracking, stable AGC (Auto Gain Control), browser-supported output-device enumeration (speaker vs Bluetooth), permission-gated device loading, selection/fallback, stopPlayback, playAudioDelta
- `useVoiceActivityDetection.ts` — VAD ScriptProcessor setup, RMS-based barge-in detection, userAudioAmplitude state
- `useRealtimeVoice.ts` — Slim orchestrator using both sub-hooks for WebSocket state, reconnection, and recording

### AGC (Auto Gain Control)
Server-side configurable AGC parameters are stored in `system_settings` (category: `voice_audio`) and exposed at `/api/settings/voice-audio`: `agc_target_rms`, `agc_min_gain`, `agc_max_gain`, `agc_attack_coeff`, `agc_release_coeff`. Client-side applies these for dynamic audio level normalization.

## Simulation Engine Architecture

The NPC simulation engine is implemented in `server/services/simulation/` and drives scenario-aware NPC behavior.

### Core engine (`server/services/simulation/engine/`)
- `evaluateUserResponse.ts` — Per-turn evaluation harness (`EvaluationHarness`, `NpcBehaviorHarness`) scoring user communication and applying NPC behavior modifiers
- `inferStageTransition.ts` — Rule-based and `FlowGraph`-based stage transition logic (`intro → conflict → negotiation → escalation/resolution`)
- `triggerIncident.ts` — Heuristic incident candidate inference and probability evaluation; constructs fully typed `Incident` objects
- `index.ts` — Re-exports all engine functions

### Supporting modules (`server/services/simulation/`)
- `simulationEngine.ts` — `applySimulationPatch`, `FlowGraph` evaluation, incident cooldown checks
- `simulationRules.ts` — Emotion patch inference from evaluation results, NPC behavior harness modifiers
- `simulationTypes.ts` — Shared types (`SimulationState`, `ScenarioStage`, `Incident`, `TurnScore`)
- `simulationPrompt.ts` — Builds the simulation state block injected into AI prompts
- `harnessReader.ts` — Reads `EvaluationHarness` / `NpcBehaviorHarness` from scenario data
- `incidentTemplates.ts` — Renders incident messages per language

## Enterprise B2B Agent API

External integrations can interact with the system via API key authentication (no JWT required).

- **Authentication**: Bearer token API key, hashed and stored in `agent_api_keys`
- **Base URL**: `/api/v1/agent/`
- **Swagger UI**: `/api/v1/agent/docs`
- **OpenAPI spec**: `/api/v1/agent/openapi.json` (dynamic — sets `servers[0].url` from `AGENT_API_PUBLIC_URL` env var or inferred from request headers)
- **Admin key management**: `/api/admin/agent-keys` (JWT + admin/operator required), UI at `/system-admin`
- **Self-service access**: Users may apply at sign-up or at `/integration`; admins approve and set the scenario allowlist in `/system-admin` (연동 신청). Approved developers create/revoke only their own keys (fixed scopes `scenarios:read`, `personas:read`, `sessions:create`, `sessions:read`; 60/min; max 3 live keys). Routes: `server/routes/integrationDevelopers.ts` (`/api/integration`, `/api/admin/integration-developers`).
- **Hosted play page** (`/play/:token`): text, microphone voice (WebSocket `/api/realtime-voice` accepts the session-bound `pla_` access token; usage/quota charged to the key owner) and optional live avatar via AvatarRouter (`/api/v1/agent/play/live/*`, paid session only after the user presses start and confirms). Access token allows message/end for the key's `sessions:create` permission. Embedding sites must allow `microphone` on the iframe.
- **Guest trial** (`/guest-demo`): account-free visitors pick a public demo scenario, fill a name/contact/consent popup, then talk by text, voice, or (when the scenario's live-avatar policy allows) live avatar. Each visitor gets one login-less proxy user and one run bound to a play-scoped token (`server/services/guestTrial.ts`); org-only scenarios are excluded and nothing enters member records.
- **LMS integration (LTI 1.3 + SCORM 1.2 / 2004)**: Standard LMS embedding via LTI 1.3 OIDC login/launch (`/api/lms/lti/login`, `/api/lms/lti/launch`, `/api/lms/lti/jwks`) with automatic real-time AGS 2.0 grade passback on AI feedback completion, plus downloadable per-scenario SCORM 1.2 and SCORM 2004 (3rd/4th Edition) ZIP packages (`/api/admin/lms/scorm-packages/:id/download`) with a self-contained runtime bridge reporting real-time AI scores and completion/pass-fail status from `/lms-play/:token`. Managed in `/system-admin` under LMS 연동.
- **Quick results for external connections**: Agent-session feedback jobs (`completionContext.kind === "agent"`) skip the full report and strategic post-processing; one AI call (`server/services/quickFeedback.ts`) stores only `overallScore` and a `summary` comment (`detailedFeedback.reportMode = "quick"`, empty `scores`). The `feedback.completed` webhook and `/sessions/:id/result` still use `buildGameResult`; per-dimension fields are empty.
- **Usage tracking**: Per-key daily aggregation in `agent_usage_daily`; alert thresholds in `agent_key_alerts`
- **Webhook system**: Outbound webhooks configured in `agent_webhooks`; delivery log in `agent_webhook_deliveries`
- **Idempotency**: `agent_idempotency_keys` table prevents duplicate operations
- **Audit log**: All agent API actions recorded in `audit_logs`
- **Authoring (drafts only)**: Keys with `scenarios:write` / `personas:write` / `rubrics:write` (admin-issued, expiry required, bounded by the owner operator's categories) use `/api/v1/agent/authoring/*`. Scenario/persona routes live in `server/routes/agentAuthoringContent.ts`; shared guard/draft/audit helpers in `server/services/agentAuthoring.ts`. Published scenarios are edited only as new draft versions; persona avatar/media fields are never writable; no media generation is exposed. Rubric routes (`server/routes/agentAuthoringRubrics.ts`) draft/edit rubric sets and dimensions with the admin validation rules, fork approved versions into new drafts, offer quality score, dry-run (daily cap `AGENT_RUBRIC_DRY_RUN_DAILY_LIMIT`, default 10 per key per UTC day) and `request-review` only; approve/reject/default/archive/delete stay human-only.
