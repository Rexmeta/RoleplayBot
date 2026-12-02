import { and, eq } from "drizzle-orm";
import { scenarios } from "@shared/schema";
import { db } from "../storage";

/** IDs of scenarios offered to every external-service API key, independent of organization permissions. */
export async function getExternalPublicScenarioIds(): Promise<string[]> {
  const rows = await db
    .select({ id: scenarios.id })
    .from(scenarios)
    .where(and(eq(scenarios.isExternalPublic, true), eq(scenarios.isDeleted, false)));
  return rows.map((r) => r.id);
}
