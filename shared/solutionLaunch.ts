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
  return { id, lang, target: '/home?scenarioId='+id+(lang ? '&lang='+lang : '') };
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
