import { isConversationLanguage } from './conversationLanguage';

// Only the non-mutating persona picker can be resumed from a marketing link.
export function solutionLaunch(path: string, search: string) {
  if (path !== '/home') return null;
  const params = new URLSearchParams(search);
  const id = params.get('scenarioId');
  if (!id || !/^[a-zA-Z0-9_-]{3,128}$/.test(id) || params.getAll('scenarioId').length !== 1 ||
      ['resumePersonaRunId','scenarioRunId','personaId'].some(k => params.has(k))) return null;
  const language = params.get('lang');
  const lang = isConversationLanguage(language) ? language : undefined;
  const versionId = params.get('versionId');
  const solutionKey = params.get('solutionKey');
  const base = '/home?scenarioId='+id+(lang ? '&lang='+lang : '');
  if (versionId === null && solutionKey === null) return { id, lang, target: base };
  if (!lang || !versionId || !solutionKey || !/^[a-zA-Z0-9_-]{3,128}$/.test(versionId) ||
      !/^[a-z0-9-]{1,80}$/.test(solutionKey) ||
      ['versionId','solutionKey','lang'].some(k => params.getAll(k).length !== 1)) return null;
  return { id, lang, versionId, solutionKey, target: base+'&versionId='+versionId+'&solutionKey='+solutionKey };
}

export function safeAuthTarget(target: string | null) {
  if (!target || !/^\/(?![\/\\])/.test(target) || /[\\\u0000-\u001f]/.test(target)) return '/home';
  try {
    const url = new URL(target,'https://app.invalid');
    if (url.origin !== 'https://app.invalid' || url.pathname.startsWith('//') || url.pathname === '/auth') return '/home';
    if (url.pathname === '/home') return solutionLaunch(url.pathname,url.search)?.target || '/home';
    return url.pathname + url.search + url.hash;
  } catch { return '/home'; }
}

export function matchesApproval(data: unknown, launch: NonNullable<ReturnType<typeof solutionLaunch>>): boolean {
  if (!launch.versionId || !launch.solutionKey || !launch.lang) return false;
  const cases = (data as {cases?: unknown})?.cases;
  if (!Array.isArray(cases) || cases.length > 100) return false;
  const selected = cases.filter(item => item?.key === launch.solutionKey);
  const item = selected[0];
  return selected.length === 1 && item.scenarioId === launch.id && item.versionId === launch.versionId &&
    Array.isArray(item.languages) && item.languages.includes(launch.lang);
}
