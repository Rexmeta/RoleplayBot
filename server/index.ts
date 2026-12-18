import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { createServer } from "http";
import { registerRoutes } from "./routes";
import { serveStatic, log } from "./static";
import { GlobalMBTICache } from "./utils/globalMBTICache";
import { runMigrations } from "./migrate";
import { checkDatabaseConnection, storage } from "./storage";
import * as pathModule from "path";
import { escapeHtml } from "./utils/htmlEscape";

// ====================================================================
// Global crash handlers – prevent silent process exits that Cloud Run
// would surface as 503 errors with no log output.
// ====================================================================
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  // Don't exit – let the request error handler deal with individual failures.
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  // Give pending I/O a moment to flush, then exit so Cloud Run restarts us.
  setTimeout(() => process.exit(1), 1000);
});

const app = express();

// ====================================================================
// CRITICAL: Open the port IMMEDIATELY for Cloud Run health checks.
// All route registration and heavy initialization happens AFTER this.
// ====================================================================
const port = parseInt(process.env.PORT || '5000', 10);
const host = "0.0.0.0"; // Cloud Run requires 0.0.0.0, not localhost

// Track whether the app has finished initializing.
let appReady = false;

// Track initialization progress for diagnostics.
const startupTimestamp = Date.now();
let initStatus = 'waiting_for_port';
let initError: string | null = null;
let initSteps: Array<{ step: string; status: string; durationMs?: number; error?: string }> = [];

function recordStep(step: string, status: 'start' | 'done' | 'error', error?: string) {
  const elapsed = Date.now() - startupTimestamp;
  if (status === 'start') {
    initSteps.push({ step, status: 'in_progress' });
    console.log(`[startup +${elapsed}ms] ${step}...`);
  } else if (status === 'done') {
    const existing = initSteps.find(s => s.step === step && s.status === 'in_progress');
    if (existing) {
      existing.status = 'done';
      existing.durationMs = elapsed;
    }
    console.log(`[startup +${elapsed}ms] ${step} - OK`);
  } else {
    const existing = initSteps.find(s => s.step === step && s.status === 'in_progress');
    if (existing) {
      existing.status = 'error';
      existing.durationMs = elapsed;
      existing.error = error;
    } else {
      initSteps.push({ step, status: 'error', durationMs: elapsed, error });
    }
    console.error(`[startup +${elapsed}ms] ${step} - FAILED: ${error}`);
  }
}

/** Mask sensitive parts of a URL for logging (hide password). */
function maskDatabaseUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = '***';
    return parsed.toString();
  } catch {
    // Not a valid URL – show first/last chars only
    if (url.length > 20) {
      return url.slice(0, 10) + '...' + url.slice(-10);
    }
    return '(invalid URL format)';
  }
}

// Liveness probe - always returns 200 so Cloud Run knows the process is alive.
app.get('/_ah/health', (_req, res) => {
  res.status(200).send('OK');
});

// Readiness / startup probe - returns 200 only after full initialisation
// (routes registered, database reachable). Cloud Run should be configured
// to use this endpoint as the startup probe so that traffic is not routed
// to the container until it is genuinely ready to serve requests.
app.get('/_ah/ready', (_req, res) => {
  if (appReady) {
    return res.status(200).send('READY');
  }
  res.status(503).send('NOT READY');
});

// Diagnostic endpoint – only accessible when DEBUG_ENDPOINT_ENABLED=true.
// This prevents leaking internal state to the public internet in production.
if (process.env.DEBUG_ENDPOINT_ENABLED === 'true') {
  app.get('/_ah/debug', (_req, res) => {
    const envVars = [
      'NODE_ENV', 'PORT', 'DATABASE_URL', 'JWT_SECRET',
      'GOOGLE_API_KEY', 'GEMINI_API_KEY', 'AI_PROVIDER',
      'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'ELEVENLABS_API_KEY',
    ];

    const envPresence: Record<string, boolean> = {};
    for (const key of envVars) {
      envPresence[key] = !!process.env[key];
    }

    const dbUrl = process.env.DATABASE_URL;
    let dbUrlInfo = 'not set';
    if (dbUrl) {
      dbUrlInfo = maskDatabaseUrl(dbUrl);
    }

    res.status(200).json({
      appReady,
      initStatus,
      initError,
      uptimeMs: Date.now() - startupTimestamp,
      steps: initSteps,
      env: envPresence,
      databaseUrlFormat: dbUrlInfo,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
    });
  });
}

// Readiness gate: while the app is initializing, serve a loading page for
// browser requests and 503 for API requests. This prevents "Cannot GET /"
// errors during the startup window before routes are registered.
app.use((req, res, next) => {
  if (appReady) {
    return next();
  }
  // Allow health/readiness probes (and debug if enabled) through
  if (req.path.startsWith('/_ah/')) {
    return next();
  }
  if (req.path.startsWith('/api') || req.path.startsWith('/objects')) {
    return res.status(503).json({ message: 'Service is starting', initStatus, initError });
  }
  res.status(503).set('Retry-After', '5').send(
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Starting up\u2026</title>' +
    '<meta http-equiv="refresh" content="3"></head>' +
    '<body style="display:flex;justify-content:center;align-items:center;height:100vh;margin:0;font-family:system-ui">' +
    '<div style="text-align:center"><p>Service is starting up&hellip;</p>' +
    '<p style="font-size:0.8em;color:#666">Status: ' + escapeHtml(initStatus) + '</p>' +
    (initError ? '<p style="font-size:0.8em;color:red">' + escapeHtml(initError) + '</p>' : '') +
    '<p style="font-size:0.7em;color:#999">Uptime: ' + Math.round((Date.now() - startupTimestamp) / 1000) + 's</p>' +
    '</div></body></html>'
  );
});

// Request timeout: prevent a single slow request from starving the
// container and causing cascading 503 errors for other requests.
const REQUEST_TIMEOUT_MS = 30_000; // 30 seconds
const LONG_REQUEST_TIMEOUT_MS = 120_000; // 2 minutes for image/video generation
const MEDIA_BACKUP_TIMEOUT_MS = 300_000; // 5 minutes for large Object Storage archives
app.use((req, res, next) => {
  // Skip health checks
  if (req.path.startsWith('/_ah/')) return next();

  const isMediaBackupEndpoint = req.path.includes('/database-backup/object-storage-media');
  const isSlowEndpoint = 
    req.path.includes('/api/image/') || 
    req.path.includes('/api/video/') ||
    req.path.includes('/generate-persona') ||
    req.path.includes('/generate-scenario-image') ||
    req.path.includes('/generate-scenario') ||
    req.path.includes('/enhance-scenario') ||
    req.path.includes('/generate-evaluation-harness') ||
    req.path.includes('/generate-player-constraints') ||
    req.path.includes('/generate-npc-behavior-harness') ||
    req.path.includes('/fill-scenario-fields') ||
    isMediaBackupEndpoint ||
    (req.method === 'POST' && req.path.includes('/feedback')) ||
    req.path.includes('/dry-run') ||
    req.path.includes('/video/generate-clip');
  
  const timeoutMs = isMediaBackupEndpoint
    ? MEDIA_BACKUP_TIMEOUT_MS
    : isSlowEndpoint ? LONG_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS;

  res.setTimeout(timeoutMs, () => {
    if (!res.headersSent) {
      console.error(`Request timeout (${timeoutMs}ms): ${req.method} ${req.path}`);
      res.status(504).json({ message: 'Request timeout' });
    } else if (isMediaBackupEndpoint && !res.destroyed) {
      console.error(`Streaming request timeout (${timeoutMs}ms): ${req.method} ${req.path}`);
      res.destroy();
    }
  });
  next();
});

const server = createServer(app);

console.log(`Starting server on ${host}:${port}...`);

server.listen(port, host, () => {
  console.log(`Server listening on ${host}:${port}`);
  initStatus = 'initializing';

  // Now that the port is open, initialize everything else.
  initializeApp().catch((err) => {
    initStatus = 'fatal_error';
    initError = err?.message || String(err);
    console.error('Fatal: Application initialization failed:', err);
    // Don't exit immediately – keep the server alive so /_ah/debug is accessible
    // for diagnosing the issue. Cloud Run will eventually kill the container
    // when the startup probe fails.
    console.error('Server will remain running for diagnostics. Hit /_ah/debug for details.');
  });
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use`);
  } else if (err.code === 'EACCES') {
    console.error(`Permission denied for port ${port}`);
  } else {
    console.error('Server error:', err);
  }
  process.exit(1);
});

// ====================================================================
// Graceful shutdown – Cloud Run sends SIGTERM before killing the
// container. We stop accepting new connections and let in-flight
// requests finish (up to 10 s) to avoid 503 errors during scale-down.
// ====================================================================
let shuttingDown = false;

function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received – starting graceful shutdown`);

  // Stop the readiness probe from advertising this instance.
  appReady = false;

  server.close(() => {
    console.log('HTTP server closed');
    process.exit(0);
  });

  // Force-exit after 10 seconds if connections don't drain.
  setTimeout(() => {
    console.error('Graceful shutdown timed out – forcing exit');
    process.exit(1);
  }, 10_000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// ====================================================================
// Full application initialization - runs AFTER the port is open.
// ====================================================================
async function initializeApp() {
  console.log('=== Application Initialization Start ===');
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`Node.js: ${process.version}`);
  console.log(`CWD: ${process.cwd()}`);

  // Log which environment variables are present (not their values)
  const secretVars = ['DATABASE_URL', 'JWT_SECRET', 'GOOGLE_API_KEY', 'GEMINI_API_KEY', 'AI_PROVIDER', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'ELEVENLABS_API_KEY'];
  for (const key of secretVars) {
    const present = !!process.env[key];
    const len = process.env[key]?.length || 0;
    console.log(`  ${key}: ${present ? `SET (${len} chars)` : 'NOT SET'}`);
  }

  // Step 0: Log which storage implementation is active
  const storageClassName = storage.constructor.name;
  recordStep(`storage_class: ${storageClassName}`, 'start');
  if (process.env.NODE_ENV === 'production' && storageClassName !== 'PostgreSQLStorage') {
    console.error(`[startup] CRITICAL: Expected PostgreSQLStorage in production but got ${storageClassName}`);
  }
  recordStep(`storage_class: ${storageClassName}`, 'done');

  // Step 0b: CORS middleware – must be registered before routes.
  // Development: allow any localhost origin.
  // Production: restrict to ALLOWED_ORIGINS env var (comma-separated list).
  // The main UI is served from the same origin so CORS is primarily needed
  // for the Agent API accessed by external B2B clients.
  recordStep('cors', 'start');
  {
    const isProd = process.env.NODE_ENV === 'production';
    const allowedOriginsEnv = process.env.ALLOWED_ORIGINS ?? '';
    const allowedOriginSet = new Set(
      allowedOriginsEnv.split(',').map(o => o.trim()).filter(Boolean)
    );

    app.use((req, res, next) => {
      const origin = req.headers.origin ?? '';
      let allowOrigin = '';

      if (isProd) {
        if (origin && allowedOriginSet.has(origin)) {
          allowOrigin = origin;
        }
      } else {
        // Development: permit localhost and Replit preview origins
        if (!origin ||
            origin.startsWith('http://localhost') ||
            origin.startsWith('http://127.0.0.1') ||
            origin.includes('.replit.dev') ||
            origin.includes('.repl.co')) {
          allowOrigin = origin || '*';
        }
      }

      if (allowOrigin) {
        res.setHeader('Access-Control-Allow-Origin', allowOrigin);
        if (allowOrigin !== '*') {
          res.setHeader('Vary', 'Origin');
          res.setHeader('Access-Control-Allow-Credentials', 'true');
        }
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Request-Id,Idempotency-Key');
        res.setHeader('Access-Control-Max-Age', '86400');
      }

      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }

      next();
    });
  }
  recordStep('cors', 'done');

  // Step 0c: Production startup secret validation.
  // In production ALL required secrets must be present before the server
  // accepts traffic. Missing secrets indicate a misconfigured deployment.
  {
    const isProd = process.env.NODE_ENV === 'production';
    const requiredInProd: Array<{ key: string; alternatives?: string[] }> = [
      { key: 'JWT_SECRET' },
      { key: 'DATABASE_URL' },
      { key: 'AGENT_API_KEY_PEPPER' },
      { key: 'GEMINI_API_KEY', alternatives: ['GOOGLE_API_KEY'] },
    ];

    const missing: string[] = [];
    for (const { key, alternatives } of requiredInProd) {
      const hasMain = !!process.env[key];
      const hasAlt = alternatives?.some(a => !!process.env[a]) ?? false;
      if (!hasMain && !hasAlt) {
        const label = alternatives ? `${key} (or ${alternatives.join('/')})` : key;
        missing.push(label);
      }
    }

    if (missing.length > 0) {
      const msg = `[startup] Missing required environment variable(s): ${missing.join(', ')}`;
      if (isProd) {
        console.error(`FATAL: ${msg}`);
        console.error('Set all required secrets on the Cloud Run service before deploying.');
        process.exit(1);
      } else {
        console.warn(`WARNING: ${msg}`);
        console.warn('These secrets are required in production. Set them before deploying.');
      }
    }
  }

  // Stripe webhook route — MUST be before express.json() so body is raw Buffer
  app.post(
    '/api/stripe/webhook',
    express.raw({ type: 'application/json' }),
    async (req: any, res: any) => {
      const signature = req.headers['stripe-signature'];
      if (!signature) return res.status(400).json({ error: 'Missing stripe-signature' });
      const sig = Array.isArray(signature) ? signature[0] : signature;
      try {
        const { WebhookHandlers } = await import('./webhookHandlers');
        await WebhookHandlers.processWebhook(req.body as Buffer, sig);

        // Handle store-specific business logic for checkout.session.completed
        try {
          const payload = JSON.parse(req.body.toString());
          if (payload?.type === 'checkout.session.completed') {
            const session = payload.data?.object;
            const { packId, orgId, unlockedBy } = session?.metadata ?? {};
            if (packId && orgId) {
              const chargeId = typeof session.payment_intent === 'string' ? session.payment_intent : null;
              await storage.grantEntitlement({
                packId,
                orgId,
                unlockedBy: unlockedBy || null,
                stripeChargeId: chargeId,
                stripeSessionId: session.id ?? null,
              });
              log(`[stripe-webhook] Granted entitlement: org=${orgId} pack=${packId} charge=${chargeId}`);
            }
          }
        } catch (bizErr: any) {
          console.error('[stripe-webhook] Business logic error:', bizErr?.message);
        }

        res.status(200).json({ received: true });
      } catch (err: any) {
        console.error('[stripe-webhook] Error:', err?.message);
        res.status(400).json({ error: 'Webhook processing error' });
      }
    }
  );

  // Step 1: Body parser middleware
  recordStep('body_parser', 'start');
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: false, limit: '10mb' }));
  recordStep('body_parser', 'done');

  // Step 2: Static asset directories
  recordStep('static_assets', 'start');
  app.use('/scenarios/images', express.static(pathModule.join(process.cwd(), 'scenarios', 'images')));
  app.use('/scenarios/videos', express.static(pathModule.join(process.cwd(), 'scenarios', 'videos')));
  app.use('/personas', express.static(pathModule.join(process.cwd(), 'attached_assets', 'personas')));
  app.use('/uploads/persona-avatars', express.static(pathModule.join(process.cwd(), 'public', 'uploads', 'persona-avatars')));
  recordStep('static_assets', 'done');

  // Step 3: Request logging middleware
  recordStep('request_logging', 'start');
  app.use((req, res, next) => {
    const start = Date.now();
    const path = req.path;
    let capturedJsonResponse: Record<string, any> | undefined = undefined;

    const originalResJson = res.json;
    res.json = function (bodyJson, ...args) {
      capturedJsonResponse = bodyJson;
      return originalResJson.apply(res, [bodyJson, ...args]);
    };

    res.on("finish", () => {
      const duration = Date.now() - start;
      if (path.startsWith("/api") || path.startsWith("/objects")) {
        let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
        if (path.startsWith("/objects")) {
          logLine += ` key=${req.query?.key || '(none)'}`;
        }
        // Response bodies can contain voice transcripts and report quotations.
        // Operational logs retain route/status/timing, never conversation content.
        if (logLine.length > 120) {
          logLine = logLine.slice(0, 119) + "\u2026";
        }
        log(logLine);
      }
    });

    next();
  });
  recordStep('request_logging', 'done');

  // Step 4: Register API routes (passes the existing server for WebSocket setup)
  recordStep('register_routes', 'start');
  initStatus = 'registering_routes';
  try {
    await registerRoutes(app, server);
    recordStep('register_routes', 'done');
  } catch (error: any) {
    recordStep('register_routes', 'error', error?.message);
    throw error;
  }

  // Step 4b: Initialize Stripe (non-blocking — skipped if not configured)
  (async () => {
    try {
      const { runMigrations } = await import('stripe-replit-sync');
      const { getStripeSync } = await import('./stripeClient');
      const databaseUrl = process.env.DATABASE_URL;
      if (!databaseUrl) return;
      await runMigrations({ databaseUrl });
      const stripeSync = await getStripeSync();
      const domains = process.env.REPLIT_DOMAINS ?? '';
      const webhookBaseUrl = `https://${domains.split(',')[0]}`;
      await stripeSync.findOrCreateManagedWebhook(`${webhookBaseUrl}/api/stripe/webhook`);
      stripeSync.syncBackfill().catch((err: any) => console.error('[stripe] syncBackfill error:', err?.message));
      log('[stripe] Initialized successfully');
    } catch (err: any) {
      console.warn('[stripe] Stripe not configured or unavailable:', err?.message);
    }
  })();

  // Step 5: Error handler (must be after routes)
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    // Handle Zod validation errors → 400
    if (err?.constructor?.name === 'ZodError' || (err?.issues && Array.isArray(err.issues))) {
      if (!res.headersSent) {
        return res.status(400).json({
          message: "Validation error",
          errors: err.issues ?? err.errors
        });
      }
      return;
    }

    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";
    if (status >= 500) {
      console.error(`[Error] ${status} ${message}`, err);
    }
    if (!res.headersSent) {
      // For 4xx errors, forward any extra structured fields attached to the error
      // (e.g. connectedScenarios, assignedOperators, errorCode, etc.) so that
      // clients can use them to explain blocking constraints.
      const SAFE_EXTRA_KEYS = [
        'error', 'errorCode', 'details', 'reason', 'prompt',
        'connectedScenarios', 'assignedOperators', 'categories', 'organizations',
        'retryAfter', 'isFreeTierLimit', 'fallbackImageUrl', 'validEmotions',
        'code', 'field', 'pack_id', 'pack_name',
      ];
      const body: Record<string, any> = { message };
      for (const key of SAFE_EXTRA_KEYS) {
        if (err[key] !== undefined) {
          body[key] = err[key];
        }
      }
      res.status(status).json(body);
    }
  });

  // Step 6: Static file serving / Vite dev server (must be last - has catch-all)
  recordStep('static_serving', 'start');
  initStatus = 'setting_up_static';
  try {
    if (app.get("env") === "development") {
      const vitePath = "./vite";
      const viteModule = await import(/* @vite-ignore */ vitePath);
      await viteModule.setupVite(app, server);
    } else {
      serveStatic(app);
    }
    recordStep('static_serving', 'done');
  } catch (error: any) {
    recordStep('static_serving', 'error', error?.message);
    throw error;
  }

  // ----------------------------------------------------------------
  // Step 7: Database readiness
  //
  // The Cloud SQL Auth Proxy sidecar may take a few seconds to start,
  // so we retry the connection several times before giving up.
  //
  // TIMING: Must complete within the startup probe window.
  // Probe config: period=5s, threshold=24 → 120s max.
  // Retry config: 15 attempts with exponential backoff (1s→5s cap) ≈ 55s max.
  // ----------------------------------------------------------------
  const DB_MAX_RETRIES = 15;
  const DB_INITIAL_DELAY_MS = 1000;
  const DB_MAX_DELAY_MS = 5000;
  const DB_BACKOFF_FACTOR = 1.5;

  if (!process.env.DATABASE_URL) {
    initStatus = 'failed_no_database_url';
    initError = 'DATABASE_URL is not set';
    console.error('FATAL: DATABASE_URL is not set. Ensure the secret is configured on the Cloud Run service.');
    console.error('Deploy with: gcloud builds submit --config cloudbuild.yaml');
    recordStep('database_url_check', 'error', 'DATABASE_URL not set');
    // Do NOT mark as ready — the startup probe will fail and Cloud Run
    // will show a clear deployment error instead of silently broken requests.
    return;
  }

  // Log masked URL for diagnostics
  console.log(`DATABASE_URL format: ${maskDatabaseUrl(process.env.DATABASE_URL)}`);

  recordStep('database_connect', 'start');
  initStatus = 'connecting_to_database';
  let dbConnected = false;

  let currentDelay = DB_INITIAL_DELAY_MS;

  for (let attempt = 1; attempt <= DB_MAX_RETRIES; attempt++) {
    try {
      console.log(`Database connection attempt ${attempt}/${DB_MAX_RETRIES}...`);
      const dbOk = await checkDatabaseConnection();
      if (dbOk) {
        console.log(`Database connection verified on attempt ${attempt}`);
        dbConnected = true;
        break;
      }
      console.warn(`Database connection attempt ${attempt} returned false`);
    } catch (error: any) {
      console.warn(`Database connection attempt ${attempt} failed: ${error.message}`);
      if (error.code) console.warn(`  Error code: ${error.code}`);
    }

    if (attempt < DB_MAX_RETRIES) {
      console.log(`Retrying in ${(currentDelay / 1000).toFixed(1)}s... (attempt ${attempt + 1} next)`);
      await new Promise(resolve => setTimeout(resolve, currentDelay));
      currentDelay = Math.min(currentDelay * DB_BACKOFF_FACTOR, DB_MAX_DELAY_MS);
    }
  }

  if (!dbConnected) {
    initStatus = 'failed_database_connection';
    initError = `Could not connect to database after ${DB_MAX_RETRIES} attempts`;
    recordStep('database_connect', 'error', initError);
    console.error(`FATAL: ${initError}`);
    console.error('Check: 1) DATABASE_URL secret value  2) PostgreSQL database availability');
    return;
  }

  recordStep('database_connect', 'done');

  // Step 8: Run database migrations
  recordStep('migrations', 'start');
  initStatus = 'running_migrations';
  try {
    await runMigrations();
    const { seedCountryCultureProfiles, seedOrganizationCultureProfiles } = await import("./services/cultureMap/seed");
    const cultureSeed = await seedCountryCultureProfiles();
    console.log(`[Culture Map] Country baselines: ${cultureSeed.inserted} inserted, ${cultureSeed.preserved} preserved (${cultureSeed.total} total)`);
    const organizationSeed = await seedOrganizationCultureProfiles();
    console.log(`[Culture Map] Organization estimates: ${organizationSeed.inserted} inserted, ${organizationSeed.updated} updated, ${organizationSeed.preserved} preserved (${organizationSeed.total} total)`);
    const { recoverFeedbackJobs } = await import('./services/feedbackGenerationService');
    await recoverFeedbackJobs();
    recordStep('migrations', 'done');
  } catch (error: any) {
    // Non-fatal: tables likely already exist from a previous deployment.
    recordStep('migrations', 'error', error?.message);
    console.error('Database migration failed (non-fatal):', error);
  }

  // Step 9: Seed sample personas (idempotent)
  recordStep('seed_sample_personas', 'start');
  initStatus = 'seeding_sample_personas';
  try {
    const { seedSamplePersonas, migrateSamplePersonaAvatars } = await import('./scripts/seedSamplePersonas');
    await seedSamplePersonas();
    await migrateSamplePersonaAvatars();
    const { generateSamplePersonaImages } = await import('./scripts/generateSamplePersonaImages');
    // 표정 이미지 일관성 수정: 현재 neutral 기준으로 모든 표정 재생성 (1회성 수정)
    const forceExpressionsRegen = process.env.FORCE_EXPRESSIONS_REGEN === 'true';
    generateSamplePersonaImages(false, forceExpressionsRegen).catch((err: any) => {
      console.warn('샘플 페르소나 이미지 생성 건너뜀 (non-fatal):', err.message);
    });
    recordStep('seed_sample_personas', 'done');
  } catch (error: any) {
    recordStep('seed_sample_personas', 'error', error?.message);
    console.error('Sample persona seeding failed (non-fatal):', error);
  }

  // Step 10: Seed sample scenes (idempotent)
  recordStep('seed_sample_scenes', 'start');
  initStatus = 'seeding_sample_scenes';
  try {
    const { seedSampleScenes } = await import('./scripts/seedSampleScenes');
    await seedSampleScenes();
    recordStep('seed_sample_scenes', 'done');
  } catch (error: any) {
    recordStep('seed_sample_scenes', 'error', error?.message);
    console.error('Sample scene seeding failed (non-fatal):', error);
  }

  // Step 10b: Seed external-connection scenarios (idempotent)
  recordStep('seed_external_scenarios', 'start');
  try {
    const { seedExternalScenarios } = await import('./scripts/seedExternalScenarios');
    await seedExternalScenarios();
    recordStep('seed_external_scenarios', 'done');
  } catch (error: any) {
    recordStep('seed_external_scenarios', 'error', error?.message);
    console.error('External scenario seeding failed (non-fatal):', error);
  }

  // Step 11a: Seed default billing plans (idempotent)
  recordStep('seed_billing_plans', 'start');
  initStatus = 'seeding_billing_plans';
  try {
    await storage.seedDefaultPlans();
    recordStep('seed_billing_plans', 'done');
  } catch (error: any) {
    recordStep('seed_billing_plans', 'error', error?.message);
    console.error('Billing plan seeding failed (non-fatal):', error);
  }

  // Step 11: Upload workplace scene images to object storage (idempotent)
  recordStep('seed_scene_images', 'start');
  initStatus = 'seeding_scene_images';
  try {
    const { seedSceneImages } = await import('./scripts/seedSceneImages');
    await seedSceneImages();
    recordStep('seed_scene_images', 'done');
  } catch (error: any) {
    recordStep('seed_scene_images', 'error', error?.message);
    console.error('Scene image upload failed (non-fatal):', error);
  }

  // All routes, middleware, and database are ready - open the gate.
  appReady = true;
  initStatus = 'ready';

  log(`serving on port ${port} (host: ${host})`);
  console.log('=== Application Ready ===');
  console.log(`Total startup time: ${Date.now() - startupTimestamp}ms`);

  // Background: non-essential cache warming.
  warmCacheInBackground();
}

function sanitizeLogData(data: Record<string, any> | undefined): string {
  if (!data) return "";
  // Keys whose values are always redacted (auth credentials, secrets)
  const sensitiveKeys = ['token', 'password', 'accessToken', 'refreshToken', 'jwt', 'secret', 'apiKey', 'authorization'];
  // Keys whose values contain conversation content – truncate instead of redact
  const contentKeys = ['content', 'message', 'messages', 'text', 'reply', 'transcript'];
  const sanitized = { ...data };
  for (const key of Object.keys(sanitized)) {
    const lower = key.toLowerCase();
    if (sensitiveKeys.some(sk => lower.includes(sk.toLowerCase()))) {
      sanitized[key] = '[REDACTED]';
    } else if (contentKeys.some(ck => lower === ck)) {
      const val = sanitized[key];
      if (typeof val === 'string' && val.length > 80) {
        sanitized[key] = val.slice(0, 80) + '…[truncated]';
      } else if (Array.isArray(val)) {
        sanitized[key] = `[${val.length} items]`;
      }
    }
  }
  return JSON.stringify(sanitized);
}

function warmCacheInBackground() {
  (async () => {
    try {
      console.log('Loading MBTI cache...');
      const mbtiCache = GlobalMBTICache.getInstance();
      await mbtiCache.preloadAllMBTIData();
      console.log('MBTI cache loaded');
    } catch (error) {
      console.error('MBTI cache preload failed (non-fatal):', error);
    }
    console.log('Background initialization complete');
  })();
}
