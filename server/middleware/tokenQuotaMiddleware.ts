import type { Request, Response, NextFunction } from "express";
import { storage } from "../storage";
import { UNLIMITED_QUOTA } from "@shared/schema";

export async function checkTokenQuota(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) {
      res.status(401).json({ error: "authentication_required" });
      return;
    }

    const { subscription, plan } =
      await storage.getOrCreateSubscription(userId);

    if (
      !Number.isFinite(plan.tokenQuotaMonthly) ||
      (plan.tokenQuotaMonthly !== UNLIMITED_QUOTA &&
        (plan.tokenQuotaMonthly < 0 ||
          !Number.isFinite(subscription.tokensUsedThisCycle) ||
          subscription.tokensUsedThisCycle < 0))
    ) {
      res.status(503).json({ error: "quota_unavailable" });
      return;
    }
    if (plan.tokenQuotaMonthly === UNLIMITED_QUOTA) {
      next();
      return;
    }

    if (subscription.tokensUsedThisCycle >= plan.tokenQuotaMonthly) {
      res.status(402).json({
        error: "quota_exceeded",
        plan: plan.name,
        used: subscription.tokensUsedThisCycle,
        limit: plan.tokenQuotaMonthly,
        message: `Monthly token quota of ${(plan.tokenQuotaMonthly / 1_000_000).toFixed(1)}M tokens exhausted. Please upgrade your plan.`,
      });
      return;
    }

    next();
  } catch {
    res.status(503).json({ error: "quota_unavailable" });
  }
}
