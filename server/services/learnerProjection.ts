// Learner wire formats are allowlists. Runtime snapshots stay on the server.
type Row = Record<string, any>;
function pick(source: Row | null | undefined, fields: string[]) {
  const result: Row = {};
  for (const key of fields) {
    const value = source?.[key];
    if (value === null || ['string','boolean','number'].includes(typeof value)) result[key] = value;
    if (Array.isArray(value)) result[key] = value.filter(item => typeof item === 'string');
  }
  return result;
}
export function learnerPersona(p: Row | null | undefined) {
  if (!p) return null;
  const base = pick(p, ['id','personaId','name','displayName','department','position','role','experience',
    'gender','mbti','isPrimary','image','imageUrl','profileImage','avatarUrl','thumbnail','avatarMode','videoUrl','imageTemplateKey']);
  if (p.expressions && typeof p.expressions === 'object' && !Array.isArray(p.expressions)) {
    const cleanExpressions: Record<string, string> = {};
    for (const [key, value] of Object.entries(p.expressions)) {
      if (typeof value === 'string' && value.trim()) {
        cleanExpressions[key] = value;
      }
    }
    if (Object.keys(cleanExpressions).length > 0) {
      base.expressions = cleanExpressions;
    }
  }
  return base;
}
export function learnerScenario(s: Row) {
  const context = s.context;
  return {
    ...pick(s, ['id','title','description','difficulty','estimatedTime','skills','categoryId','image','thumbnail',
      'introVideoUrl','introVideoMode','objectiveType','objectives','isDemo','isPublic','isExternalPublic',
      'storeListed','storePriceUsd','storePackId','targetDurationMinutes','targetTurns','minValidTurns',
      'sourceLocale','useVideoAvatar','personaSwitchMode','inactiveOrganizationName','_translated','_translationLocale','_runtimeSnapshotBound']),
    context: context ? {
      ...pick(context, ['situation','timeline','stakes','playerRoleText']),
      playerRole: typeof context.playerRole === 'string' ? context.playerRole :
        pick(context.playerRole, ['position','department','experience','responsibility']),
    } : undefined,
    personas: Array.isArray(s.personas) ? s.personas.map(learnerPersona).filter(Boolean) : [],
  };
}
export function learnerTranslation(t: Row) {
  return {
    ...pick(t, ['scenarioId','locale','title','description','situation','timeline','stakes','playerRole','objectives','skills']),
    personaContexts: Array.isArray(t.personaContexts) ? t.personaContexts.map(learnerPersona).filter(Boolean) : [],
  };
}
export function learnerRun(row: Row): Row {
  const { gatewayOrgId, competencyBinding, scenarioSnapshot, evaluationHarnessSnapshot, rubricSnapshot, personaSnapshot, personaRuns, feedback, ...rest } = row;
  if (feedback !== undefined) rest.feedback = feedback && typeof feedback === 'object' && !Array.isArray(feedback) ? learnerRun(feedback) : feedback;
  if (personaSnapshot !== undefined) rest.personaSnapshot = learnerPersona(personaSnapshot);
  if (Array.isArray(personaRuns)) rest.personaRuns = personaRuns.map(learnerRun);
  return rest;
}

