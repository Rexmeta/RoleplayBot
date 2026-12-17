/**
 * 수동 실행용: `npx tsx server/scripts/seedIndustryScenarios.ts`
 * "Industries"·"Use cases" 조직의 카테고리별로 대표 시나리오 1개 + 평가 루브릭(승인 상태) 1세트를 만든다.
 * 이미 있으면 건너뛴다(멱등). 서버 시작 시 자동 실행하지 않는다.
 */
import { and, eq, ilike } from "drizzle-orm";
import { categories, evaluationCriteriaSets, evaluationDimensions, organizations, scenarios } from "@shared/schema";
import { db } from "../storage";
import {
  INDUSTRY_SCENARIO_DEFINITIONS,
  buildScoringRubric,
  type IndustryScenarioDefinition,
} from "../data/industryScenarioDefinitions";
import { USE_CASE_ORGANIZATION_NAME, USE_CASE_SCENARIO_DEFINITIONS } from "../data/useCaseScenarioDefinitions";

export function buildIndustryScenarioRow(def: IndustryScenarioDefinition, categoryId: string) {
  const p = def.persona;
  return {
    id: def.id,
    title: def.title,
    description: def.description,
    difficulty: def.difficulty,
    estimatedTime: def.estimatedTime,
    skills: def.skills,
    categoryId,
    objectiveType: def.objectiveType,
    context: def.context,
    objectives: def.objectives,
    successCriteria: def.successCriteria,
    personas: [{
      id: p.personaRef, personaRef: p.personaRef, mbti: p.mbti, gender: p.gender, name: p.name,
      department: p.department, position: p.position, experience: p.experience, stance: p.stance,
      goal: p.goal, tradeoff: p.tradeoff, entryLine: p.entryLine, triggerHints: p.triggerHints, isPrimary: true,
    }],
    recommendedFlow: [p.personaRef],
    evaluationCriteriaSetId: def.criteriaSetId,
    targetDurationMinutes: 8,
    targetTurns: 10,
    minValidTurns: 4,
    personaSwitchMode: "none" as const,
    sourceLocale: "ko",
    isPublic: true,
  };
}

export async function seedIndustryScenarios() {
  await seedGroup("Industries", INDUSTRY_SCENARIO_DEFINITIONS);
  await seedGroup(USE_CASE_ORGANIZATION_NAME, USE_CASE_SCENARIO_DEFINITIONS);
}

async function seedGroup(orgName: string, defs: IndustryScenarioDefinition[]) {
  const [org] = await db.select().from(organizations).where(eq(organizations.name, orgName)).limit(1);
  if (!org) throw new Error(`'${orgName}' 조직을 찾을 수 없습니다.`);

  for (const def of defs) {
    const [cat] = await db.select().from(categories)
      .where(and(eq(categories.organizationId, org.id), ilike(categories.name, def.categoryName))).limit(1);
    if (!cat) throw new Error(`카테고리 '${def.categoryName}'를 찾을 수 없습니다.`);

    await db.transaction(async (tx) => {
      const [set] = await tx.select({ id: evaluationCriteriaSets.id }).from(evaluationCriteriaSets)
        .where(eq(evaluationCriteriaSets.id, def.criteriaSetId)).limit(1);
      if (!set) {
        await tx.insert(evaluationCriteriaSets).values({
          id: def.criteriaSetId, name: def.rubric.name, description: def.rubric.description,
          categoryId: cat.id, status: "approved", approvedAt: new Date(), isDefault: false, isActive: true, version: 1,
        });
        await tx.insert(evaluationDimensions).values(def.rubric.dimensions.map((d, i) => ({
          criteriaSetId: def.criteriaSetId, key: d.key, name: d.name, description: d.description, icon: d.icon,
          weight: d.weight, displayOrder: i + 1, isActive: true,
          scoringRubric: buildScoringRubric(d.levels),
        })));
      }
      const [existing] = await tx.select({ id: scenarios.id }).from(scenarios).where(eq(scenarios.id, def.id)).limit(1);
      if (!existing) await tx.insert(scenarios).values(buildIndustryScenarioRow(def, cat.id));
      console.log(`${existing ? "유지" : "생성"}: ${def.categoryName} → ${def.title}`);
    });
  }
}

if (process.argv[1]?.endsWith("seedIndustryScenarios.ts")) {
  seedIndustryScenarios().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}
