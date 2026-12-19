import type { SolutionCatalogValidationSource, SolutionCatalogScenarioRecord } from './solutionCatalog';
import { publicSolutionCatalog } from './solutionCatalog';
import { CONVERSATION_LANGUAGES } from '../../shared/conversationLanguage';

// Release manifest for the 14 public marketing briefs. Never infer approval from visibility.
export const marketingKeys = ["insurance","technology","telecommunications","financial-services","education","human-resources","contact-centers","enterprise","leadership-development","sales-enablement","customer-service","talent-development","employee-onboarding","training-providers"];

export async function checkMothle(source: SolutionCatalogValidationSource & {
  getAllScenarios(): Promise<SolutionCatalogScenarioRecord[]>
}, config?: string) {
  const records = await source.getAllScenarios();
  const published = await publicSolutionCatalog(source,config);
  const rows = [];
  for (const key of marketingKeys) {
    const candidates = records.filter(s => !s.isDeleted && s.contentxScenarioKey === key &&
      s.contentxPackageId === 'roleplayx-solutions-'+key);
    const status = candidates.length === 0 ? 'missing' : candidates.length > 1 ? 'duplicate' :
      candidates[0].isPublic !== true ? 'private' : null;
    if (status) { rows.push({key,status}); continue; }
    const scenarioId = candidates[0].id;
    const version = await source.getLatestPublishedVersion(scenarioId);
    if (!version || version.status !== 'published' || version.scenarioId !== scenarioId) {
      rows.push({key,status:'unpublished'}); continue;
    }
    const translations = await source.getScenarioTranslations(scenarioId);
    const available = CONVERSATION_LANGUAGES.filter(lang=>translations.some(t=>t.locale===lang && t.title?.trim()));
    const approved = published.cases.find(c=>c.key===key && c.scenarioId===scenarioId && c.versionId===version.id)?.languages ?? [];
    rows.push({key,scenarioId,versionId:version.id,available,approved,
      status:!available.length?'missing_translation':!approved.length?'approval_required':
        approved.length===CONVERSATION_LANGUAGES.length?'ready':'partial'});
  }
  return rows;
}
