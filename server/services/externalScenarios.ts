import { and, eq } from "drizzle-orm";
import { scenarios, integrationDevelopers } from "@shared/schema";
import { db } from "../storage";

/** IDs of scenarios offered to every external-service API key, independent of organization permissions. */
export async function getExternalPublicScenarioIds(): Promise<string[]> {
  const rows = await db
    .select({ id: scenarios.id })
    .from(scenarios)
    .where(and(eq(scenarios.isExternalPublic, true), eq(scenarios.isDeleted, false)));
  return rows.map((r) => r.id);
}

/** 외부 연동을 신청해 승인된 회원인지 확인한다. */
export async function isApprovedIntegrationMember(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ status: integrationDevelopers.status })
    .from(integrationDevelopers)
    .where(eq(integrationDevelopers.userId, userId))
    .limit(1);
  return row?.status === "approved";
}
