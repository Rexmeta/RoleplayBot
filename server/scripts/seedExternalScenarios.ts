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

// 최초 배포 때 쓰던 페르소나(이미지·라이브 아바타 미설정). 이 값일 때만 새 페르소나로 한 번 교체한다.
const LEGACY_PERSONA_REFS: Record<string, string> = {
  "ext-robotics-01-mentor-meeting": "enfj",
  "ext-robotics-02-deadline-request": "estj",
  "ext-robotics-03-schedule-blame": "estp",
  "ext-robotics-04-price-negotiation": "entj",
  "ext-robotics-05-low-rating-feedback": "isfj",
  "ext-robotics-06-customer-claim": "istj",
  "ext-robotics-07-exec-roi-report": "intj",
  "ext-robotics-08-division-head-talk": "entp",
  "ext-robotics-09-board-budget": "intp",
};

/** Idempotent: creates missing scenarios and keeps the external flag on; later admin edits are kept (only the legacy persona is swapped once). */
export async function seedExternalScenarios() {
  let created = 0;
  for (const def of EXTERNAL_SCENARIO_DEFINITIONS) {
    const [existing] = await db.select({ id: scenarios.id, isExternalPublic: scenarios.isExternalPublic, personas: scenarios.personas })
      .from(scenarios).where(eq(scenarios.id, def.id)).limit(1);
    if (!existing) {
      await db.insert(scenarios).values(buildExternalScenarioRow(def));
      created += 1;
    } else {
      const row = buildExternalScenarioRow(def);
      const current = (existing.personas as any[] | null)?.[0]?.personaRef;
      const patch: Record<string, unknown> = {};
      if (!existing.isExternalPublic) patch.isExternalPublic = true;
      if (current && current === LEGACY_PERSONA_REFS[def.id] && current !== def.persona.personaRef) {
        patch.personas = row.personas;
        patch.recommendedFlow = row.recommendedFlow;
      }
      if (Object.keys(patch).length) await db.update(scenarios).set(patch).where(eq(scenarios.id, def.id));
    }
  }
  console.log(`🤖 외부 연결용 시나리오: ${created}개 생성, ${EXTERNAL_SCENARIO_DEFINITIONS.length - created}개 유지`);
}
