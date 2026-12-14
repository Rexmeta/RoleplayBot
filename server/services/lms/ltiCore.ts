import { createPublicKey, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "../../storage/db";
import { lmsLtiKeys, lmsLtiNonces, lmsLtiPlatforms, type LmsLtiPlatform } from "@shared/schema";

const OIDC_NONCE_TTL_MS = 10 * 60 * 1000;
const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;

interface CachedJwks {
  keys: Array<Record<string, any>>;
  expiresAt: number;
}

const jwksCache = new Map<string, CachedJwks>();

export const LTI_CLAIMS = {
  MESSAGE_TYPE: "https://purl.imsglobal.org/spec/lti/claim/message_type",
  VERSION: "https://purl.imsglobal.org/spec/lti/claim/version",
  DEPLOYMENT_ID: "https://purl.imsglobal.org/spec/lti/claim/deployment_id",
  RESOURCE_LINK: "https://purl.imsglobal.org/spec/lti/claim/resource_link",
  CONTEXT: "https://purl.imsglobal.org/spec/lti/claim/context",
  ROLES: "https://purl.imsglobal.org/spec/lti/claim/roles",
  CUSTOM: "https://purl.imsglobal.org/spec/lti/claim/custom",
  AGS_ENDPOINT: "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint",
} as const;

export const LTI_AGS_SCORE_SCOPE = "https://purl.imsglobal.org/spec/lti-ags/scope/score";

/**
 * Return the active RSA-2048 signing keypair, generating and persisting one on first use.
 */
export async function ensureActiveLtiKey() {
  const existing = await db
    .select()
    .from(lmsLtiKeys)
    .where(eq(lmsLtiKeys.isActive, true))
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  const kid = `lti-${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const jwkObj = createPublicKey(publicKey).export({ format: "jwk" }) as Record<string, any>;
  const publicJwk = {
    ...jwkObj,
    kid,
    use: "sig",
    alg: "RS256",
  };

  const [inserted] = await db
    .insert(lmsLtiKeys)
    .values({
      kid,
      publicJwk,
      privateKeyPem: privateKey,
      isActive: true,
    })
    .returning();

  return inserted;
}

export async function getPublicJwks(): Promise<{ keys: Array<Record<string, any>> }> {
  await ensureActiveLtiKey();
  const rows = await db.select().from(lmsLtiKeys).where(eq(lmsLtiKeys.isActive, true));
  return {
    keys: rows.map((r) => r.publicJwk as Record<string, any>),
  };
}

export async function findLtiPlatform(issuer: string, clientId?: string | null): Promise<LmsLtiPlatform | null> {
  const cleanIssuer = issuer.trim().replace(/\/+$/, "");
  const rows = await db
    .select()
    .from(lmsLtiPlatforms)
    .where(eq(lmsLtiPlatforms.isActive, true));

  const matches = rows.filter((p) => p.issuer.trim().replace(/\/+$/, "") === cleanIssuer);
  if (matches.length === 0) return null;
  if (clientId) {
    return matches.find((p) => p.clientId === clientId) ?? null;
  }
  return matches[0] ?? null;
}

export interface OidcLoginInput {
  iss: string;
  login_hint: string;
  target_link_uri?: string;
  lti_message_hint?: string;
  client_id?: string;
}

export async function createOidcLoginRedirect(input: OidcLoginInput, redirectUri: string) {
  const platform = await findLtiPlatform(input.iss, input.client_id);
  if (!platform) {
    throw new Error(`Unregistered or inactive LTI 1.3 platform for issuer: ${input.iss}`);
  }

  const state = `st_${randomBytes(24).toString("base64url")}`;
  const nonce = `nc_${randomBytes(24).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + OIDC_NONCE_TTL_MS);

  await db.insert(lmsLtiNonces).values({
    state,
    nonce,
    platformId: platform.id,
    targetLinkUri: input.target_link_uri || redirectUri,
    expiresAt,
  });

  const authUrl = new URL(platform.authLoginUrl);
  authUrl.searchParams.set("scope", "openid");
  authUrl.searchParams.set("response_type", "id_token");
  authUrl.searchParams.set("response_mode", "form_post");
  authUrl.searchParams.set("prompt", "none");
  authUrl.searchParams.set("client_id", platform.clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("login_hint", input.login_hint);
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("nonce", nonce);
  if (input.lti_message_hint) {
    authUrl.searchParams.set("lti_message_hint", input.lti_message_hint);
  }

  return { redirectUrl: authUrl.toString(), state, platform };
}

async function fetchPlatformJwks(jwksUrl: string, forceRefresh = false): Promise<Array<Record<string, any>>> {
  const now = Date.now();
  const cached = jwksCache.get(jwksUrl);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    return cached.keys;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(jwksUrl, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch platform JWKS (HTTP ${res.status})`);
    }
    const body = (await res.json()) as { keys?: Array<Record<string, any>> };
    const keys = Array.isArray(body?.keys) ? body.keys : [];
    jwksCache.set(jwksUrl, { keys, expiresAt: now + JWKS_CACHE_TTL_MS });
    return keys;
  } finally {
    clearTimeout(timer);
  }
}

export interface VerifiedLtiLaunch {
  platform: LmsLtiPlatform;
  lmsUserId: string;
  lmsUserName: string;
  lmsUserEmail: string | null;
  lmsContextId: string | null;
  lmsResourceLinkId: string | null;
  custom: Record<string, string>;
  agsLineItemUrl: string | null;
  agsScopes: string[];
}

export function extractLtiClaims(payload: Record<string, any>, platform: LmsLtiPlatform): VerifiedLtiLaunch {
  const version = payload[LTI_CLAIMS.VERSION];
  if (version !== "1.3.0") {
    throw new Error(`Unsupported LTI version: ${String(version ?? "missing")}`);
  }

  const messageType = payload[LTI_CLAIMS.MESSAGE_TYPE];
  if (messageType !== "LtiResourceLinkRequest") {
    throw new Error(`Unsupported LTI message_type: ${String(messageType ?? "missing")}`);
  }

  const deploymentId = payload[LTI_CLAIMS.DEPLOYMENT_ID];
  if (platform.deploymentId && deploymentId && platform.deploymentId !== deploymentId) {
    throw new Error("LTI deployment_id mismatch");
  }

  const sub = typeof payload.sub === "string" && payload.sub.trim() ? payload.sub.trim() : null;
  if (!sub) {
    throw new Error("LTI id_token missing required 'sub' claim");
  }

  const name =
    (typeof payload.name === "string" && payload.name.trim()) ||
    [payload.given_name, payload.family_name].filter((v) => typeof v === "string" && v.trim()).join(" ") ||
    `LMS Learner (${sub.slice(0, 8)})`;

  const email = typeof payload.email === "string" && payload.email.trim() ? payload.email.trim() : null;
  const context = payload[LTI_CLAIMS.CONTEXT] as Record<string, any> | undefined;
  const resourceLink = payload[LTI_CLAIMS.RESOURCE_LINK] as Record<string, any> | undefined;
  const rawCustom = (payload[LTI_CLAIMS.CUSTOM] as Record<string, unknown> | undefined) ?? {};
  const custom: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawCustom)) {
    if (v !== null && v !== undefined) {
      custom[k] = String(v);
    }
  }

  const ags = payload[LTI_CLAIMS.AGS_ENDPOINT] as Record<string, any> | undefined;
  const agsLineItemUrl = typeof ags?.lineitem === "string" && ags.lineitem.trim() ? ags.lineitem.trim() : null;
  const agsScopes = Array.isArray(ags?.scope) ? ags.scope.map(String) : [];

  return {
    platform,
    lmsUserId: sub,
    lmsUserName: name,
    lmsUserEmail: email,
    lmsContextId: typeof context?.id === "string" ? context.id : null,
    lmsResourceLinkId: typeof resourceLink?.id === "string" ? resourceLink.id : null,
    custom,
    agsLineItemUrl,
    agsScopes,
  };
}

/**
 * Verify an LTI 1.3 OIDC form_post launch (`id_token` + `state`).
 * Atomically consumes the one-time `state`/`nonce` record to prevent replay.
 */
export async function verifyLtiLaunchToken(
  idToken: string,
  state: string,
  jwksLoader: (jwksUrl: string, forceRefresh?: boolean) => Promise<Array<Record<string, any>>> = fetchPlatformJwks,
): Promise<VerifiedLtiLaunch> {
  const now = new Date();
  const [nonceRow] = await db
    .update(lmsLtiNonces)
    .set({ consumedAt: now })
    .where(
      and(
        eq(lmsLtiNonces.state, state),
        isNull(lmsLtiNonces.consumedAt),
        gt(lmsLtiNonces.expiresAt, now),
      ),
    )
    .returning();

  if (!nonceRow) {
    throw new Error("Invalid, expired, or already-used LTI OIDC state");
  }

  const [platform] = await db
    .select()
    .from(lmsLtiPlatforms)
    .where(and(eq(lmsLtiPlatforms.id, nonceRow.platformId), eq(lmsLtiPlatforms.isActive, true)))
    .limit(1);

  if (!platform) {
    throw new Error("LTI platform is no longer active");
  }

  const decoded = jwt.decode(idToken, { complete: true }) as {
    header?: { kid?: string; alg?: string };
    payload?: Record<string, any>;
  } | null;

  if (!decoded?.header || !decoded.payload) {
    throw new Error("Malformed LTI id_token");
  }

  const kid = decoded.header.kid;
  let keys = await jwksLoader(platform.jwksUrl, false);
  let jwk = kid ? keys.find((k) => k.kid === kid) : keys[0];
  if (!jwk && kid) {
    keys = await jwksLoader(platform.jwksUrl, true);
    jwk = keys.find((k) => k.kid === kid);
  }
  if (!jwk) {
    throw new Error(`No matching public key found in platform JWKS${kid ? ` for kid=${kid}` : ""}`);
  }

  const publicKey = createPublicKey({ key: jwk as any, format: "jwk" });
  const verified = jwt.verify(idToken, publicKey, {
    algorithms: ["RS256", "RS384", "RS512"],
    audience: platform.clientId,
    clockTolerance: 30,
  }) as Record<string, any>;

  const tokenIss = String(verified.iss || "").trim().replace(/\/+$/, "");
  const expectedIss = platform.issuer.trim().replace(/\/+$/, "");
  if (tokenIss !== expectedIss) {
    throw new Error(`LTI issuer mismatch: expected ${expectedIss}, got ${tokenIss}`);
  }

  if (verified.nonce !== nonceRow.nonce) {
    throw new Error("LTI nonce mismatch");
  }

  return extractLtiClaims(verified, platform);
}
