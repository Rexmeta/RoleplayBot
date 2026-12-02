/**
 * Hosted play screen + token-authenticated play API for end users.
 *
 *  GET  /play/:token                      → HTML page (embeddable; frame-ancestors = key.allowedOrigins)
 *  POST /api/v1/agent/play/redeem         → consume the single-use link, get a session-bound access token
 *  POST /api/v1/agent/play/messages       → same handler as POST /sessions/:id/messages
 *  POST /api/v1/agent/play/end            → same handler as POST /sessions/:id/end
 *
 * The access token is bound to exactly one session and one issuing key; the
 * key's scopes, rate limit and usage metering still apply.
 */
import { Router, type Request, type Response, type NextFunction } from "express";
import { randomBytes } from "crypto";
import { z } from "zod";
import { agentError, attachAgentRequestId } from "../middleware/agentApiKeyMiddleware";
import { agentRateLimiter, handleSendMessage, handleEndSession } from "./agentApi";
import { peekLinkToken, redeemLinkToken, resolveAccessToken, sanitizeOrigins } from "../services/agentPlayLink";
import { fileManager } from "../services/fileManager";
import { conversationAvatarSessions } from "../services/liveAvatar/conversationSessions";
import { AvatarIdentityError } from "../services/liveAvatar/delegatedIdentity";
import { readFile } from "fs/promises";
import path from "path";
import { renderPlayErrorPage } from "../views/agentPlayPage";
import { bindPlayProxyUser } from "../services/agentPlayProxy";

// ── Page ─────────────────────────────────────────────────────────────────────
export const agentPlayPageRouter = Router();

// 대화창의 라이브 아바타 영상 연결용 클라이언트(자체 호스팅; 외부 CDN 미사용).
agentPlayPageRouter.get("/_assets/livekit-client.mjs", async (_req, res) => {
  try {
    const file = path.join(process.cwd(), "node_modules/livekit-client/dist/livekit-client.esm.mjs");
    res.type("application/javascript").setHeader("Cache-Control", "public, max-age=86400");
    res.send(await readFile(file));
  } catch (err) {
    console.error("[agentPlay] livekit asset error:", err);
    res.status(404).end();
  }
});

// 대화창 화면은 앱의 롤플레이 화면(SPA)이다. 여기서는 임베드 허용 출처 헤더만 붙이고 SPA로 넘긴다.
// 페이지 GET은 링크를 소비하지 않는다(미리보기 봇이 일회용 링크를 쓰지 못하게). 소비는 redeem POST에서 한다.
agentPlayPageRouter.get("/:token", async (req, res, next) => {
  let ctx = null;
  try {
    ctx = await peekLinkToken(req.params.token);
  } catch (err) {
    console.error("[agentPlay] page lookup failed:", err);
  }
  const origins = ctx ? sanitizeOrigins(ctx.key.allowedOrigins) : [];
  // No configured origin → the page cannot be framed anywhere.
  res.setHeader("Content-Security-Policy", `frame-ancestors ${origins.length > 0 ? origins.join(" ") : "'none'"}`);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (!ctx) {
    const nonce = randomBytes(16).toString("base64");
    res.setHeader("Content-Security-Policy", `default-src 'none'; style-src 'nonce-${nonce}'; frame-ancestors 'none'`);
    res.status(410).type("html").send(renderPlayErrorPage(nonce));
    return;
  }
  next();
});

// ── API ──────────────────────────────────────────────────────────────────────
export const agentPlayApiRouter = Router();
agentPlayApiRouter.use(attachAgentRequestId);

agentPlayApiRouter.post("/redeem", async (req: any, res) => {
  try {
    const parsed = z.object({ token: z.string().min(10).max(200) }).safeParse(req.body);
    if (!parsed.success) {
      agentError(res, 400, "validation_error", "Invalid request body.");
      return;
    }
    const redeemed = await redeemLinkToken(parsed.data.token);
    if (!redeemed) {
      agentError(res, 401, "invalid_play_token", "Play link is invalid, expired or already used.");
      return;
    }
    const { session, key, link, accessToken } = redeemed;
    const scenarios = await fileManager.getAllScenarios().catch(() => []);
    const personaName = scenarios
      .find((s: any) => s.id === session.scenarioId)?.personas?.find((p: any) => p.id === session.personaId)?.name ?? null;
    // 로컬 확인만 수행한다. 유료 아바타 호출은 사용자가 시작 버튼을 누를 때만 일어난다.
    let liveAvatar = false;
    try {
      const sel = await conversationAvatarSessions.selection(key.ownerUserId, session.personaRunId);
      liveAvatar = Boolean(sel.configured && sel.blockers.length === 0 && String(sel.personaId) === String(session.personaId));
    } catch { liveAvatar = false; }
    // 앱 화면이 쓰는 임시 사용자와 이 대화에만 쓰는 제한 토큰.
    const proxy = await bindPlayProxyUser(session, new Date(link.accessExpiresAt));
    res.setHeader("Cache-Control", "no-store");
    res.json({
      appToken: proxy.token,
      liveAvatar,
      personaRunId: session.personaRunId,
      scenarioId: session.scenarioId,
      personaId: session.personaId,
      accessToken,
      accessExpiresAt: link.accessExpiresAt?.toISOString?.() ?? link.accessExpiresAt,
      sessionId: session.id,
      externalSessionId: session.externalSessionId ?? null,
      language: session.language,
      personaName,
      allowedOrigins: sanitizeOrigins(key.allowedOrigins),
      requestId: req.agentRequestId,
    });
  } catch (err) {
    console.error("[agentPlay] redeem error:", err);
    agentError(res, 500, "internal_error", "Failed to redeem play link.");
  }
});

function requirePlayAccess(scope: "sessions:message" | "sessions:end") {
  return async (req: any, res: Response, next: NextFunction) => {
    try {
      const header = req.headers.authorization as string | undefined;
      const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
      const ctx = token ? await resolveAccessToken(token) : null;
      if (!ctx) {
        agentError(res, 401, "invalid_play_token", "Play access token is invalid or expired.");
        return;
      }
      // 링크는 sessions:create 권한 키만 발급할 수 있고, 그 세션의 대화·종료는 링크 소유자 권한에 포함된다.
      const scopes = ctx.key.scopes ?? [];
      if (!scopes.includes(scope) && !scopes.includes("sessions:create")) {
        agentError(res, 403, "missing_scope", `This API key is missing the required scope: ${scope}`);
        return;
      }
      // Bind the request to the token's session only; client-supplied ids are ignored.
      req.agentKey = ctx.key;
      req.agentOrgId = ctx.key.organizationId;
      req.playPersonaRunId = ctx.session.personaRunId ?? null;
      req.params = { id: ctx.session.id };
      delete req.headers["idempotency-key"];
      next();
    } catch (err) {
      console.error("[agentPlay] access check error:", err);
      agentError(res, 500, "internal_error", "Internal server error.");
    }
  };
}

agentPlayApiRouter.post("/messages", requirePlayAccess("sessions:message"), agentRateLimiter, handleSendMessage);
// 서버 쪽 안전장치: 대화를 끝낼 때 남아 있는 라이브 아바타(유료) 세션이 있으면 함께 종료한다.
async function endLiveAvatarBestEffort(req: any, _res: Response, next: NextFunction) {
  try {
    const key = req.agentKey;
    const run = req.playPersonaRunId as string | null;
    if (run) {
      const recovered = await conversationAvatarSessions.recover(key.ownerUserId, run);
      if (recovered.session) await conversationAvatarSessions.stop(key.ownerUserId, run, recovered.session.id, true);
    }
  } catch (error) {
    console.warn("[agentPlay] best-effort live avatar cleanup failed:", error instanceof Error ? error.message : error);
  }
  next();
}
agentPlayApiRouter.post("/end", requirePlayAccess("sessions:end"), endLiveAvatarBestEffort, agentRateLimiter, handleEndSession);


// ── Live avatar (AvatarRouter) ───────────────────────────────────────────────
// 소유 확인은 링크 발급 키의 소유자 기준이며, 유료 세션 생성은 /live/sessions POST(시작 버튼)에서만 일어난다.
function playAccessFor(allowEnded: boolean) {
  return async (req: any, res: Response, next: NextFunction) => playAccessImpl(req, res, next, allowEnded);
}
const playAccess = playAccessFor(false);
// 종료된 대화의 유료 아바타 세션도 정리할 수 있도록 상태·종료 요청은 대화 종료 후에도 허용한다.
const playCleanupAccess = playAccessFor(true);
async function playAccessImpl(req: any, res: Response, next: NextFunction, allowEnded: boolean) {
  try {
    const header = req.headers.authorization as string | undefined;
    const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const ctx = token ? await resolveAccessToken(token) : null;
    if (!ctx || (!allowEnded && ctx.session.status !== "active") || !ctx.session.personaRunId) {
      agentError(res, 401, "invalid_play_token", "Play access token is invalid or expired.");
      return;
    }
    if (!(ctx.key.scopes ?? []).includes("sessions:create")) {
      agentError(res, 403, "missing_scope", "This API key is missing the required scope: sessions:create");
      return;
    }
    req.playCtx = ctx;
    next();
  } catch (err) {
    console.error("[agentPlay] live access check error:", err);
    agentError(res, 500, "internal_error", "Internal server error.");
  }
}

function liveHandler(fn: (owner: string, conversationId: string, ctx: any, req: any) => Promise<unknown>, status = 200) {
  return async (req: any, res: Response) => {
    const ctx = req.playCtx;
    try {
      res.setHeader("Cache-Control", "no-store");
      res.status(status).json(await fn(ctx.key.ownerUserId, ctx.session.personaRunId, ctx, req));
    } catch (error) {
      if (error instanceof AvatarIdentityError) {
        res.status(error.status).json({ code: error.code, error: error.code });
        return;
      }
      console.error("[agentPlay] live avatar error:", error);
      agentError(res, 500, "internal_error", "Live avatar request failed.");
    }
  };
}

const liveSessionId = (req: any) => String(req.params.id);
const noBody = (req: any) => {
  if (Object.keys(req.body ?? {}).length) throw new AvatarIdentityError("avatar_lifecycle_parameters_not_accepted", 400);
};

agentPlayApiRouter.post("/live/sessions", playAccess, liveHandler(async (owner, conversationId, ctx, req) => {
  if (!z.object({ consent: z.literal(true) }).strict().safeParse(req.body).success) {
    throw new AvatarIdentityError("avatar_explicit_consent_required", 400);
  }
  const selection = await conversationAvatarSessions.selection(owner, conversationId);
  if (!selection.configured || String(selection.personaId) !== String(ctx.session.personaId)) {
    throw new AvatarIdentityError("avatar_persona_mismatch", 409);
  }
  if (selection.blockers.length) throw new AvatarIdentityError(selection.blockers[0], 409);
  return conversationAvatarSessions.create(owner, conversationId, String(ctx.session.personaId));
}, 201));
agentPlayApiRouter.get("/live/session", playAccess, liveHandler((o, c) => conversationAvatarSessions.recover(o, c)));
agentPlayApiRouter.get("/live/sessions/:id", playCleanupAccess, liveHandler((o, c, _x, req) => conversationAvatarSessions.session(o, c, liveSessionId(req))));
agentPlayApiRouter.get("/live/sessions/:id/connection", playAccess, liveHandler((o, c, _x, req) => conversationAvatarSessions.connection(o, c, liveSessionId(req))));
agentPlayApiRouter.post("/live/sessions/:id/media-ready", playAccess, liveHandler(async (o, c, _x, req) => { noBody(req); return conversationAvatarSessions.mediaReady(o, c, liveSessionId(req)); }));
agentPlayApiRouter.post("/live/sessions/:id/end", playCleanupAccess, liveHandler(async (o, c, _x, req) => { noBody(req); return conversationAvatarSessions.stop(o, c, liveSessionId(req), true); }));
