import { isConversationLanguage } from '../../shared/conversationLanguage';

export type SolutionCatalogScenarioRecord = {
  id: string;
  isPublic?: boolean | null;
  isDeleted?: boolean | null;
  contentxScenarioKey?: string | null;
  contentxPackageId?: string | null;
};

export type SolutionCatalogVersionRecord = {
  id: string;
  scenarioId: string;
  status: string;
};

export type SolutionCatalogTranslationRecord = {
  locale: string;
  title?: string | null;
};

export type SolutionCatalogSource = {
  getScenario(id: string): Promise<SolutionCatalogScenarioRecord | undefined>;
  getLatestPublishedVersion(id: string): Promise<SolutionCatalogVersionRecord | undefined>;
};

export type SolutionCatalogValidationSource = SolutionCatalogSource & {
  getScenarioTranslations(id: string): Promise<SolutionCatalogTranslationRecord[]>;
};

export type SolutionCatalogIssueCode =
  | 'config_missing'
  | 'config_invalid_json'
  | 'config_invalid_format'
  | 'entry_invalid'
  | 'duplicate_key'
  | 'scenario_not_found'
  | 'scenario_deleted'
  | 'scenario_not_public'
  | 'scenario_key_mismatch'
  | 'scenario_package_mismatch'
  | 'published_version_missing'
  | 'version_mismatch'
  | 'translation_missing';

export interface SolutionCatalogIssue {
  code: SolutionCatalogIssueCode;
  key: string | null;
  scenarioId?: string;
  expectedVersionId?: string;
  actualVersionId?: string | null;
  missingLocales?: string[];
  message: string;
}

export interface SolutionCatalogValidationReport {
  ok: boolean;
  totalEntries: number;
  validEntries: number;
  invalidEntries: number;
  issues: SolutionCatalogIssue[];
}

type ValidApprovalRule = {
  key: string;
  scenarioId: string;
  versionId: string;
  languages: string[];
};

const KEY_PATTERN = /^[a-z0-9-]{1,80}$/;
const ID_PATTERN = /^[a-zA-Z0-9_-]{3,128}$/;
const PACKAGE_ID_PREFIX = 'roleplayx-solutions-';
const MAX_APPROVAL_RULES = 100;

function isValidApprovalRule(item: unknown): item is ValidApprovalRule {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.key === 'string' &&
    KEY_PATTERN.test(candidate.key) &&
    typeof candidate.scenarioId === 'string' &&
    ID_PATTERN.test(candidate.scenarioId) &&
    typeof candidate.versionId === 'string' &&
    ID_PATTERN.test(candidate.versionId) &&
    Array.isArray(candidate.languages) &&
    candidate.languages.length > 0 &&
    candidate.languages.every(isConversationLanguage)
  );
}

// Explicit approval binds public marketing metadata to an immutable version.
// Never serialize a scenario, a persona or an organization into the catalog.
export async function solutionCatalog(source: SolutionCatalogSource, config: string | undefined) {
  const empty = { cases: [] };
  if (!config) return empty;
  let rules: unknown;
  try { rules = JSON.parse(config); } catch { return empty; }
  if (!Array.isArray(rules) || rules.length > MAX_APPROVAL_RULES) return empty;
  const seen = new Set<string>();
  const approved = [];
  for (const item of rules) {
    if (!isValidApprovalRule(item) || seen.has(item.key)) return empty;
    seen.add(item.key);
    const scenario = await source.getScenario(item.scenarioId);
    if (!scenario || scenario.id !== item.scenarioId || scenario.isPublic !== true || scenario.isDeleted
      || scenario.contentxScenarioKey !== item.key || scenario.contentxPackageId !== PACKAGE_ID_PREFIX + item.key) continue;
    const version = await source.getLatestPublishedVersion(item.scenarioId);
    if (version?.status !== 'published' || version.scenarioId !== item.scenarioId || version.id !== item.versionId) continue;
    approved.push({ key: item.key, scenarioId: scenario.id, versionId: version.id, languages: Array.from(new Set<string>(item.languages)) });
  }
  return { cases: approved };
}

// Match the translation guard used by validateSolutionCatalog before advertising a locale.
export async function publicSolutionCatalog(source: SolutionCatalogValidationSource, config: string | undefined) {
  const approved = await solutionCatalog(source, config);
  const cases = [];
  for (const item of approved.cases) {
    const translations = await source.getScenarioTranslations(item.scenarioId);
    const available = new Set(translations.filter(t => typeof t.title === 'string' && t.title.trim()).map(t => t.locale));
    const languages = item.languages.filter(lang => available.has(lang));
    if (languages.length) cases.push({...item, languages});
  }
  return {cases};
}

export async function validateSolutionCatalog(
  source: SolutionCatalogValidationSource,
  config: string | undefined,
): Promise<SolutionCatalogValidationReport> {
  if (!config || !config.trim()) {
    return {
      ok: false,
      totalEntries: 0,
      validEntries: 0,
      invalidEntries: 0,
      issues: [
        {
          code: 'config_missing',
          key: null,
          message: 'ROLEPLAYX_SOLUTION_APPROVALS가 설정되지 않았습니다.',
        },
      ],
    };
  }

  let rules: unknown;
  try {
    rules = JSON.parse(config);
  } catch {
    return {
      ok: false,
      totalEntries: 0,
      validEntries: 0,
      invalidEntries: 0,
      issues: [
        {
          code: 'config_invalid_json',
          key: null,
          message: 'ROLEPLAYX_SOLUTION_APPROVALS JSON 파싱에 실패했습니다.',
        },
      ],
    };
  }

  if (!Array.isArray(rules) || rules.length > MAX_APPROVAL_RULES) {
    const count = Array.isArray(rules) ? rules.length : 0;
    return {
      ok: false,
      totalEntries: count,
      validEntries: 0,
      invalidEntries: count,
      issues: [
        {
          code: 'config_invalid_format',
          key: null,
          message: Array.isArray(rules)
            ? `승인 목록 항목 수(${rules.length})가 최대 허용치(${MAX_APPROVAL_RULES})를 초과했습니다.`
            : 'ROLEPLAYX_SOLUTION_APPROVALS는 JSON 배열이어야 합니다.',
        },
      ],
    };
  }

  const seen = new Set<string>();
  const issues: SolutionCatalogIssue[] = [];
  let validEntries = 0;
  let invalidEntries = 0;

  for (let index = 0; index < rules.length; index++) {
    const raw = rules[index];
    if (!isValidApprovalRule(raw)) {
      const rawKey =
        raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).key === 'string'
          ? ((raw as Record<string, unknown>).key as string)
          : null;
      issues.push({
        code: 'entry_invalid',
        key: rawKey,
        message: `승인 항목[${index}]의 형식이 올바르지 않습니다 (key, scenarioId, versionId, languages 확인 필요).`,
      });
      invalidEntries += 1;
      continue;
    }

    if (seen.has(raw.key)) {
      issues.push({
        code: 'duplicate_key',
        key: raw.key,
        scenarioId: raw.scenarioId,
        message: `중복된 솔루션 키입니다: ${raw.key}`,
      });
      invalidEntries += 1;
      continue;
    }
    seen.add(raw.key);

    const entryIssues: SolutionCatalogIssue[] = [];
    const scenario = await source.getScenario(raw.scenarioId);
    if (!scenario || scenario.id !== raw.scenarioId) {
      entryIssues.push({
        code: 'scenario_not_found',
        key: raw.key,
        scenarioId: raw.scenarioId,
        message: `DB에서 시나리오를 찾을 수 없습니다 (scenarioId=${raw.scenarioId}).`,
      });
      issues.push(...entryIssues);
      invalidEntries += 1;
      continue;
    }

    if (scenario.isDeleted) {
      entryIssues.push({
        code: 'scenario_deleted',
        key: raw.key,
        scenarioId: raw.scenarioId,
        message: `시나리오가 삭제 상태입니다 (scenarioId=${raw.scenarioId}).`,
      });
    }

    if (scenario.isPublic !== true) {
      entryIssues.push({
        code: 'scenario_not_public',
        key: raw.key,
        scenarioId: raw.scenarioId,
        message: `시나리오가 비공개 상태입니다 (isPublic=${String(scenario.isPublic)}).`,
      });
    }

    if (scenario.contentxScenarioKey !== raw.key) {
      entryIssues.push({
        code: 'scenario_key_mismatch',
        key: raw.key,
        scenarioId: raw.scenarioId,
        message: `contentxScenarioKey 불일치 (expected=${raw.key}, actual=${String(scenario.contentxScenarioKey ?? null)}).`,
      });
    }

    const expectedPackageId = PACKAGE_ID_PREFIX + raw.key;
    if (scenario.contentxPackageId !== expectedPackageId) {
      entryIssues.push({
        code: 'scenario_package_mismatch',
        key: raw.key,
        scenarioId: raw.scenarioId,
        message: `contentxPackageId 불일치 (expected=${expectedPackageId}, actual=${String(scenario.contentxPackageId ?? null)}).`,
      });
    }

    const version = await source.getLatestPublishedVersion(raw.scenarioId);
    if (!version || version.status !== 'published' || version.scenarioId !== raw.scenarioId) {
      entryIssues.push({
        code: 'published_version_missing',
        key: raw.key,
        scenarioId: raw.scenarioId,
        expectedVersionId: raw.versionId,
        actualVersionId: version?.id ?? null,
        message: `최신 published 버전을 찾을 수 없습니다 (approvedVersionId=${raw.versionId}).`,
      });
    } else if (version.id !== raw.versionId) {
      entryIssues.push({
        code: 'version_mismatch',
        key: raw.key,
        scenarioId: raw.scenarioId,
        expectedVersionId: raw.versionId,
        actualVersionId: version.id,
        message: `최신 published 버전 불일치 (approved=${raw.versionId}, latestPublished=${version.id}) — 시나리오 재게시 후 ROLEPLAYX_SOLUTION_APPROVALS 갱신이 필요합니다.`,
      });
    }

    const translations = await source.getScenarioTranslations(raw.scenarioId);
    const availableLocales = new Set(
      translations
        .filter((t) => typeof t.title === 'string' && t.title.trim().length > 0)
        .map((t) => t.locale),
    );
    const requiredLocales = Array.from(new Set<string>(raw.languages));
    const missingLocales = requiredLocales.filter((locale) => !availableLocales.has(locale));
    if (missingLocales.length > 0) {
      entryIssues.push({
        code: 'translation_missing',
        key: raw.key,
        scenarioId: raw.scenarioId,
        missingLocales,
        message: `승인 언어 번역 누락: ${missingLocales.join(', ')}`,
      });
    }

    if (entryIssues.length > 0) {
      issues.push(...entryIssues);
      invalidEntries += 1;
    } else {
      validEntries += 1;
    }
  }

  return {
    ok: issues.length === 0,
    totalEntries: rules.length,
    validEntries,
    invalidEntries,
    issues,
  };
}

export function formatSolutionCatalogValidationReport(
  report: SolutionCatalogValidationReport,
): string {
  const lines: string[] = [];
  if (report.ok) {
    lines.push(
      `[PASS] 솔루션 카탈로그 정합성 검증 통과 (총 ${report.totalEntries}건 모두 정상)`,
    );
    return lines.join('\n');
  }

  lines.push(
    `[FAIL] 솔루션 카탈로그 정합성 검증 실패 (총 ${report.totalEntries}건 중 정상 ${report.validEntries}건, 문제 ${report.invalidEntries}건, 오류 ${report.issues.length}건)`,
  );
  for (const issue of report.issues) {
    const label = issue.key ?? 'config';
    lines.push(`  - [${label}] (${issue.code}) ${issue.message}`);
  }
  return lines.join('\n');
}
