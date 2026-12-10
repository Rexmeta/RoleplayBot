import { and, asc, eq, isNull } from "drizzle-orm";
import { scenarios } from "@shared/schema";
import type { GuestScenario } from "@shared/guestDemo";
import { db } from "../storage/db";
import { storage } from "../storage";
import { assertOrganizationContentAccess } from "./scenarios/organizationOverride";

const eligible = and(eq(scenarios.isPublic, true), eq(scenarios.isDemo, true),
  eq(scenarios.isDeleted, false), eq(scenarios.storeListed, false), isNull(scenarios.storePackId));

const fields = {
  id: scenarios.id, title: scenarios.title, description: scenarios.description,
  context: scenarios.context, difficulty: scenarios.difficulty, objectives: scenarios.objectives,
  personas: scenarios.personas, targetTurns: scenarios.targetTurns,
  organizationId: scenarios.organizationId, categoryId: scenarios.categoryId,
};

// 조직 전용 콘텐츠는 계정 없는 방문자에게 보이지 않는다.
async function publicToGuests(row: any) {
  try { await assertOrganizationContentAccess(null, row); return true; } catch { return false; }
}

function prepare(row: Pick<typeof scenarios.$inferSelect, keyof typeof fields>) {
  const actors = (row.personas ?? []).filter(actor => actor && typeof actor.id === "string" && actor.id && actor.name?.trim());
  const actor = actors.find(candidate => candidate.isPrimary) ?? actors[0];
  if (!actor) return null;
  const summary: GuestScenario = {
    id: row.id, title: row.title, description: row.description,
    situation: row.context?.situation || row.description,
    partner: { name: actor.name, role: [actor.department, actor.position].filter(Boolean).join(" · ") },
  };
  const turnLimit = Math.max(3, Math.min(row.targetTurns, 10));
  return { summary, actor, scenario: {
    id: row.id, title: row.title, description: row.description, difficulty: row.difficulty,
    context: row.context ?? undefined, objectives: row.objectives ?? undefined,
    personas: [actor], targetTurns: turnLimit,
  }, turnLimit };
}

// 라이브 아바타는 시나리오 정책이 허용되고 배역에 아바타가 설정된 경우에만 안내한다. 로컬 조회만 한다.
async function liveAvatarReady(scenarioId: string, actor: any) {
  try {
    const policy = await storage.getSystemSetting("live_avatar_policy", scenarioId);
    if (policy?.value !== "true") return false;
    const ref = actor?.mbti ?? actor?.personaRef?.replace(/\.json$/i, "");
    const persona = ref ? await storage.getMbtiPersona(ref) : null;
    return Boolean(persona?.liveAvatar);
  } catch {
    return false;
  }
}

export const guestDemoScenarios = {
  async list() {
    const rows = await db.select(fields).from(scenarios).where(eligible).orderBy(asc(scenarios.title), asc(scenarios.id));
    const items = await Promise.all(rows.map(async row => {
      const prepared = await publicToGuests(row) ? prepare(row) : null;
      return prepared ? { ...prepared.summary, liveAvatar: await liveAvatarReady(row.id, prepared.actor) } : null;
    }));
    // 라이브 아바타 가능한 시나리오를 먼저 보여 준다.
    return items.filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => Number(b.liveAvatar) - Number(a.liveAvatar));
  },
  async get(id: string) {
    const [row] = await db.select(fields).from(scenarios).where(and(eligible, eq(scenarios.id, id))).limit(1);
    return row && await publicToGuests(row) ? prepare(row) : null;
  },
};
