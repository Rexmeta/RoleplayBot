import { createHash, randomUUID } from "node:crypto";
import type { RequestHandler } from "express";

export function fingerprint(id: unknown) {
  return typeof id === "string" && id
    ? createHash("sha256").update(id).digest("hex")
    : null;
}
// Use the route template, never the URL, body, transcript or query string.
export function accessAudit(
  area: "calibration" | "privacy" | "identity" | "competency" | "analytics" | "hr" | "conversation" | "coach" | "ledger",
): RequestHandler {
  return (req, res, next) => {
    const eventId = randomUUID();
    res.set("Cache-Control", "private, no-store");
    let emitted = false;
    function emit() {
      if (emitted) return;
      emitted = true;
      const actor = (req as any).user;

      console.info(
        JSON.stringify({
          event: "access.v1",
          eventId,
          at: new Date().toISOString(),
          area,
          method: req.method,
          route: typeof req.route?.path === "string" ? req.route.path : null,
          actor: fingerprint(actor?.id),
          org: fingerprint(
            res.locals.reviewOrg ??
              actor?.assignedOrganizationId ??
              actor?.organizationId,
          ),
          resource: fingerprint(
            req.params?.id ?? req.params?.personaRunId ?? req.params?.userId,
          ),
          subject: fingerprint(area === "hr" ? req.query.userId : area === "identity" ? res.locals.identitySubject : null),
          ...(area === "identity" && typeof res.locals.identityEnabled === "boolean" ? { enabled: res.locals.identityEnabled } : {}),
          ...(area === "privacy" && res.locals.privacyDecision ? { decision: res.locals.privacyDecision } : {}),
          status: res.writableFinished ? res.statusCode : 499,
        }),
      );
    }
    res.once("finish", emit);
    res.once("close", emit);
    next();
  };
}
