import { eq } from "drizzle-orm";
import { scenarios } from "@shared/schema";
import { db } from "../storage";
import {
  EXTERNAL_SCENARIO_DEFINITIONS,
  type ExternalScenarioDefinition,
} from "../data/externalScenarioDefinitions";

const DEFAULT_CRITERIA_SET_ID = "default-criteria-set";

export function buildExternalScenarioRow(def: ExternalScenarioDefinition) {
  const p = def.persona;
  return {
    id: def.id,
    title: def.title,
    description: def.description,
    difficulty: def.difficulty,
    estimatedTime: def.estimatedTime,
    skills: def.skills,
    objectiveType: def.objectiveType,
    context: def.context,
    objectives: def.objectives,
    successCriteria: def.successCriteria,
    // Exactly one persona per scenario; media comes from the MBTI persona record at read time.
    personas: [{
      id: p.personaRef,
      personaRef: p.personaRef,
      mbti: p.mbti,
      gender: p.gender,
      name: p.name,
      department: p.department,
      position: p.position,
      experience: p.experience,
      stance: p.stance,
      goal: p.goal,
      tradeoff: p.tradeoff,
      entryLine: p.entryLine,
      triggerHints: p.triggerHints,
      isPrimary: true,
    }],
    recommendedFlow: [p.personaRef],
    evaluationCriteriaSetId: DEFAULT_CRITERIA_SET_ID,
    targetDurationMinutes: 8,
    targetTurns: 10,
    minValidTurns: 4,
    personaSwitchMode: "none" as const,
    sourceLocale: "ko",
    // External-only: hidden from the in-app library, offered to every external API key.
    isPublic: false,
    isDemo: false,
    isExternalPublic: true,
  };
}

/** Idempotent: creates missing scenarios and keeps the external flag on; never overwrites later admin edits. */
export async function seedExternalScenarios() {
  let created = 0;
  for (const def of EXTERNAL_SCENARIO_DEFINITIONS) {
    const [existing] = await db.select({ id: scenarios.id, isExternalPublic: scenarios.isExternalPublic })
      .from(scenarios).where(eq(scenarios.id, def.id)).limit(1);
    if (!existing) {
      await db.insert(scenarios).values(buildExternalScenarioRow(def));
      created += 1;
    } else if (!existing.isExternalPublic) {
      await db.update(scenarios).set({ isExternalPublic: true }).where(eq(scenarios.id, def.id));
    }
  }
  console.log(`🤖 외부 연결용 시나리오: ${created}개 생성, ${EXTERNAL_SCENARIO_DEFINITIONS.length - created}개 유지`);
}
