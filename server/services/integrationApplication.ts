import { z } from "zod";
import { db } from "../storage/db";
import { integrationDevelopers } from "@shared/schema";

export const integrationApplicationSchema = z.object({
  serviceName: z.string().trim().min(1, "서비스 이름을 입력해주세요").max(100),
  purpose: z.string().trim().max(1000).default(""),
});

export async function createIntegrationApplication(
  userId: string,
  input: z.infer<typeof integrationApplicationSchema>,
) {
  const [row] = await db
    .insert(integrationDevelopers)
    .values({ userId, serviceName: input.serviceName, purpose: input.purpose })
    .onConflictDoNothing()
    .returning();
  return row ?? null;
}
