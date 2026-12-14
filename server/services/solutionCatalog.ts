import { isConversationLanguage } from '../../shared/conversationLanguage';

type Source = {
  getScenario(id: string): Promise<{ id: string; isPublic?: boolean | null; isDeleted?: boolean | null;
    contentxScenarioKey?: string | null; contentxPackageId?: string | null } | undefined>;
  getLatestPublishedVersion(id: string): Promise<{ id: string; scenarioId: string; status: string } | undefined>;
};
const id = /^[a-zA-Z0-9_-]{3,128}$/;

// Explicit approval binds public marketing metadata to an immutable version.
// Never serialize a scenario, a persona or an organization into the catalog.
export async function solutionCatalog(source: Source, config: string | undefined) {
  const empty = { cases: [] };
  if (!config) return empty;
  let rules: unknown;
  try { rules = JSON.parse(config); } catch { return empty; }
  if (!Array.isArray(rules) || rules.length > 100) return empty;
  const seen = new Set<string>();
  const approved = [];
  for (const item of rules) {
    if (!item || typeof item.key !== 'string' || !/^[a-z0-9-]{1,80}$/.test(item.key)
      || typeof item.scenarioId !== 'string' || !id.test(item.scenarioId)
      || typeof item.versionId !== 'string' || !id.test(item.versionId)
      || !Array.isArray(item.languages) || !item.languages.length
      || !item.languages.every(isConversationLanguage) || seen.has(item.key)) return empty;
    seen.add(item.key);
    const scenario = await source.getScenario(item.scenarioId);
    if (!scenario || scenario.id !== item.scenarioId || scenario.isPublic !== true || scenario.isDeleted
      || scenario.contentxScenarioKey !== item.key || scenario.contentxPackageId !== 'roleplayx-solutions-'+item.key) continue;
    const version = await source.getLatestPublishedVersion(item.scenarioId);
    if (version?.status !== 'published' || version.scenarioId !== item.scenarioId || version.id !== item.versionId) continue;
    approved.push({ key: item.key, scenarioId: scenario.id, versionId: version.id, languages: Array.from(new Set<string>(item.languages)) });
  }
  return { cases: approved };
}
