import type { ComplexScenario } from '@/lib/scenario-system';

export const EVALUATION_CRITERIA_SNAPSHOT_KEY = '_evaluationCriteriaSnapshot';
export const RUNTIME_PERSONA_PROFILE_KEY = '_runtimeProfile';

type ScenarioRunLike = {
  scenarioId: string;
  scenarioSnapshot?: unknown;
  evaluationHarnessSnapshot?: unknown;
};

function isRecord(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A published run snapshot is authoritative for runtime behavior. Live scenario
 * data is retained only for legacy and unpublished runs that have no snapshot.
 */
export function resolveRuntimeScenario(
  scenarioRun: ScenarioRunLike,
  liveScenario?: ComplexScenario | Record<string, any> | null,
): Record<string, any> | null {
  if (isRecord(scenarioRun.scenarioSnapshot)) {
    return {
      ...scenarioRun.scenarioSnapshot,
      id: scenarioRun.scenarioSnapshot.id ?? scenarioRun.scenarioId,
      evaluationHarness: isRecord(scenarioRun.evaluationHarnessSnapshot)
        ? scenarioRun.evaluationHarnessSnapshot
        : scenarioRun.scenarioSnapshot.evaluationHarness ?? null,
    };
  }
  // No binding means a legacy/OFF run: later authoring must not add culture
  // to an already running native conversation. New cultural runs are frozen.
  if (liveScenario?.personas?.some((actor: any) => actor.culture !== undefined)) {
    return { ...liveScenario, personas: liveScenario.personas.map((actor: any) => {
      const { culture: _culture, ...legacyActor } = actor;
      return legacyActor;
    }) };
  }
  return liveScenario ? { ...liveScenario } : null;
}

export function findRuntimePersona(scenario: Record<string, any>, personaId: string): any | null {
  const personas = Array.isArray(scenario.personas) ? scenario.personas : [];
  const normalizedPersonaId = personaId.toLowerCase();
  return personas.find((persona: any) =>
    persona?.id === personaId ||
    persona?.id?.toLowerCase() === normalizedPersonaId ||
    persona?.personaRef?.replace('.json', '').toLowerCase() === normalizedPersonaId
  ) ?? null;
}

export function getSnapshotEvaluationCriteria(scenario: Record<string, any> | null): any | null {
  const snapshot = scenario?.[EVALUATION_CRITERIA_SNAPSHOT_KEY];
  return isRecord(snapshot) && Array.isArray(snapshot.dimensions) ? snapshot : null;
}

export function assertImportedSnapshotComplete(snapshot: Record<string, any>): void {
  if (snapshot.contentxPackageId && !getSnapshotEvaluationCriteria(snapshot)) {
    throw new Error('Imported scenario snapshot is missing its published evaluation criteria');
  }
  if (
    snapshot.contentxPackageId &&
    Array.isArray(snapshot.personas) &&
    snapshot.personas.some((persona: any) => !isRecord(persona?.[RUNTIME_PERSONA_PROFILE_KEY]))
  ) {
    throw new Error('Imported scenario snapshot is missing a published persona runtime profile');
  }
}

/** 작성된 목표가 하나도 없을 때의 자리표시 값. 참조 비교로 실제 목표와 구분한다. */
export const UNSET_PERSONA_GOALS: readonly string[] = Object.freeze(['목표 달성']);

export function buildRuntimePersonaProfile(
  scenarioPersona: Record<string, any>,
  liveMbtiPersona?: Record<string, any> | null,
  snapshotBound = false,
): Record<string, any> {
  const profile = snapshotBound
    ? (scenarioPersona[RUNTIME_PERSONA_PROFILE_KEY] ?? scenarioPersona)
    : (liveMbtiPersona ?? scenarioPersona);
  const communicationPatterns = profile.communication_patterns ?? profile.communicationPatterns ?? {};
  const background = profile.background ?? {};
  const avatarMode = scenarioPersona.avatarMode ?? profile.avatarMode;
  const liveAvatar = scenarioPersona.liveAvatar ?? profile.liveAvatar;
  return {
    id: scenarioPersona.id,
    name: scenarioPersona.name,
    role: scenarioPersona.position ?? scenarioPersona.role,
    department: scenarioPersona.department,
    personality: profile.communication_style ?? profile.communicationStyle ?? scenarioPersona.personality ?? scenarioPersona.stance ?? '균형 잡힌 의사소통',
    responseStyle: communicationPatterns.opening_style ?? scenarioPersona.responseStyle ?? scenarioPersona.entryLine ?? '상황에 맞는 방식으로 대화 시작',
    // profile.goals: 실행 시작 때 저장한 _runtimeProfile은 이미 해석된 goals만 갖는다.
    goals: communicationPatterns.win_conditions ?? profile.goals ?? scenarioPersona.goals
      ?? (scenarioPersona.goal ? [scenarioPersona.goal] : UNSET_PERSONA_GOALS),
    background: background.personal_values?.join?.(', ') ?? background.personalValues?.join?.(', ') ?? scenarioPersona.background ?? scenarioPersona.experience ?? '전문성',
    // The ledger's scenario snapshot is also the runtime source for live media.
    // Do not drop the saved selection when reducing a persona to its runtime profile.
    ...(avatarMode !== undefined ? { avatarMode } : {}),
    ...(liveAvatar !== undefined ? { liveAvatar: structuredClone(liveAvatar) } : {}),
  };
}