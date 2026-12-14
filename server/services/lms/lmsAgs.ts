import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { db } from "../../storage/db";
import { lmsLaunches, lmsLtiPlatforms } from "@shared/schema";
import { ensureActiveLtiKey, LTI_AGS_SCORE_SCOPE } from "./ltiCore";

export interface AgsScorePayload {
  userId: string;
  scoreGiven: number;
  scoreMaximum: number;
  comment?: string;
  timestamp: string;
  activityProgress: "Initialized" | "Started" | "InProgress" | "Submitted" | "Completed";
  gradingProgress: "FullyGraded" | "Pending" | "PendingManual" | "Failed" | "NotReady";
}

export function buildScoresEndpointUrl(lineItemUrl: string): string {
  const parsed = new URL(lineItemUrl);
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = cleanPath.endsWith("/scores") ? cleanPath : `${cleanPath}/scores`;
  return parsed.toString();
}

export function buildAgsScorePayload(args: {
  lmsUserId: string;
  scoreRaw: number;
  scoreMax?: number;
  comment?: string | null;
  completed?: boolean;
}): AgsScorePayload {
  const scoreMax = args.scoreMax ?? 100;
  const clamped = Math.max(0, Math.min(scoreMax, Math.round(args.scoreRaw)));
  return {
    userId: args.lmsUserId,
    scoreGiven: clamped,
    scoreMaximum: scoreMax,
    ...(args.comment ? { comment: args.comment.slice(0, 1000) } : {}),
    timestamp: new Date().toISOString(),
    activityProgress: args.completed === false ? "InProgress" : "Completed",
    gradingProgress: args.completed === false ? "Pending" : "FullyGraded",
  };
}

/**
 * Request an OAuth 2.0 access token from the LMS platform using RS256 client_assertion
 * and post the learner's AI score & completion status to the AGS lineitem `/scores` endpoint.
 */
export async function sendLtiAgsScore(
  launchId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; error?: string }> {
  const [launch] = await db.select().from(lmsLaunches).where(eq(lmsLaunches.id, launchId)).limit(1);
  if (!launch) {
    return { ok: false, error: "Launch record not found" };
  }
  if (launch.protocol !== "lti13" || !launch.platformId || !launch.agsLineItemUrl || !launch.lmsUserId) {
    await db
      .update(lmsLaunches)
      .set({ passbackStatus: "not_applicable" })
      .where(eq(lmsLaunches.id, launchId));
    return { ok: false, error: "AGS lineitem or platform not configured for this launch" };
  }

  if (launch.agsScopes.length > 0 && !launch.agsScopes.includes(LTI_AGS_SCORE_SCOPE)) {
    const err = "Platform did not grant AGS score scope";
    await db
      .update(lmsLaunches)
      .set({
        passbackStatus: "failed",
        passbackError: err,
        passbackAttempts: (launch.passbackAttempts ?? 0) + 1,
      })
      .where(eq(lmsLaunches.id, launchId));
    return { ok: false, error: err };
  }

  const [platform] = await db
    .select()
    .from(lmsLtiPlatforms)
    .where(eq(lmsLtiPlatforms.id, launch.platformId))
    .limit(1);

  if (!platform) {
    const err = "LTI platform record not found";
    await db
      .update(lmsLaunches)
      .set({
        passbackStatus: "failed",
        passbackError: err,
        passbackAttempts: (launch.passbackAttempts ?? 0) + 1,
      })
      .where(eq(lmsLaunches.id, launchId));
    return { ok: false, error: err };
  }

  const attempts = (launch.passbackAttempts ?? 0) + 1;

  try {
    const signingKey = await ensureActiveLtiKey();
    const nowSec = Math.floor(Date.now() / 1000);
    const clientAssertion = jwt.sign(
      {
        iss: platform.clientId,
        sub: platform.clientId,
        aud: platform.authTokenUrl,
        iat: nowSec,
        exp: nowSec + 300,
        jti: randomUUID(),
      },
      signingKey.privateKeyPem,
      {
        algorithm: "RS256",
        header: { alg: "RS256", kid: signingKey.kid },
      },
    );

    const tokenBody = new URLSearchParams({
      grant_type: "client_credentials",
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: clientAssertion,
      scope: LTI_AGS_SCORE_SCOPE,
    });

    const tokenRes = await fetchImpl(platform.authTokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: tokenBody.toString(),
    });

    if (!tokenRes.ok) {
      const txt = await tokenRes.text().catch(() => "");
      throw new Error(`AGS token request failed (HTTP ${tokenRes.status}): ${txt.slice(0, 200)}`);
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      throw new Error("AGS token response missing access_token");
    }

    const scoresUrl = buildScoresEndpointUrl(launch.agsLineItemUrl);
    const payload = buildAgsScorePayload({
      lmsUserId: launch.lmsUserId,
      scoreRaw: launch.scoreRaw ?? 0,
      scoreMax: launch.scoreMax ?? 100,
      comment: launch.feedbackSummary,
      completed: launch.status === "completed",
    });

    const scoreRes = await fetchImpl(scoresUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        "Content-Type": "application/vnd.ims.lis.v1.score+json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!scoreRes.ok) {
      const txt = await scoreRes.text().catch(() => "");
      throw new Error(`AGS score POST failed (HTTP ${scoreRes.status}): ${txt.slice(0, 200)}`);
    }

    await db
      .update(lmsLaunches)
      .set({
        passbackStatus: "sent",
        passbackError: null,
        passbackAttempts: attempts,
        passbackSentAt: new Date(),
      })
      .where(eq(lmsLaunches.id, launchId));

    return { ok: true };
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[LMS AGS] Passback failed for launch ${launchId}:`, msg);
    await db
      .update(lmsLaunches)
      .set({
        passbackStatus: "failed",
        passbackError: msg.slice(0, 500),
        passbackAttempts: attempts,
      })
      .where(eq(lmsLaunches.id, launchId));
    return { ok: false, error: msg };
  }
}
