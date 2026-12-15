import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatSolutionCatalogValidationReport,
  solutionCatalog,
  validateSolutionCatalog,
  type SolutionCatalogScenarioRecord,
  type SolutionCatalogTranslationRecord,
  type SolutionCatalogValidationSource,
  type SolutionCatalogVersionRecord,
} from '../../server/services/solutionCatalog';
import {
  parseValidateSolutionCatalogArgs,
  runSolutionCatalogValidation,
} from '../../scripts/validateSolutionCatalog';

type FixtureRecord = {
  scenario?: SolutionCatalogScenarioRecord;
  version?: SolutionCatalogVersionRecord;
  translations?: SolutionCatalogTranslationRecord[];
};

function makeSource(records: Record<string, FixtureRecord>): SolutionCatalogValidationSource {
  return {
    async getScenario(id: string) {
      return records[id]?.scenario;
    },
    async getLatestPublishedVersion(id: string) {
      return records[id]?.version;
    },
    async getScenarioTranslations(id: string) {
      return records[id]?.translations ?? [];
    },
  };
}

function healthyFixture(key: string, scenarioId: string, versionId: string, locales = ['ko', 'en', 'zh', 'ja']): FixtureRecord {
  return {
    scenario: {
      id: scenarioId,
      isPublic: true,
      isDeleted: false,
      contentxScenarioKey: key,
      contentxPackageId: `roleplayx-solutions-${key}`,
    },
    version: {
      id: versionId,
      scenarioId,
      status: 'published',
    },
    translations: locales.map((locale) => ({
      locale,
      title: `Title (${locale})`,
    })),
  };
}

describe('validateSolutionCatalog', () => {
  it('passes when all approved scenarios match public DB records, latest published versions, and translations', async () => {
    const approvals = [
      { key: 'onboarding-a', scenarioId: 'scen-001', versionId: 'ver-001', languages: ['ko', 'en', 'zh', 'ja'] },
      { key: 'sales-b', scenarioId: 'scen-002', versionId: 'ver-002', languages: ['ko', 'en'] },
    ];
    const source = makeSource({
      'scen-001': healthyFixture('onboarding-a', 'scen-001', 'ver-001', ['ko', 'en', 'zh', 'ja']),
      'scen-002': healthyFixture('sales-b', 'scen-002', 'ver-002', ['ko', 'en']),
    });
    const config = JSON.stringify(approvals);

    const report = await validateSolutionCatalog(source, config);
    expect(report).toEqual({
      ok: true,
      totalEntries: 2,
      validEntries: 2,
      invalidEntries: 0,
      issues: [],
    });

    // Invariant: passing validation guarantees solutionCatalog does not silently drop any entry.
    const catalog = await solutionCatalog(source, config);
    expect(catalog.cases).toHaveLength(2);
    expect(catalog.cases.map((c) => c.key)).toEqual(['onboarding-a', 'sales-b']);
  });

  it('reports version_mismatch with key, approved version, and latest published version after republish', async () => {
    const config = JSON.stringify([
      { key: 'republished-case', scenarioId: 'scen-101', versionId: 'ver-old', languages: ['ko', 'en'] },
    ]);
    const source = makeSource({
      'scen-101': {
        ...healthyFixture('republished-case', 'scen-101', 'ver-new', ['ko', 'en']),
      },
    });

    const report = await validateSolutionCatalog(source, config);
    expect(report.ok).toBe(false);
    expect(report.validEntries).toBe(0);
    expect(report.invalidEntries).toBe(1);
    expect(report.issues).toHaveLength(1);
    expect(report.issues[0]).toMatchObject({
      code: 'version_mismatch',
      key: 'republished-case',
      scenarioId: 'scen-101',
      expectedVersionId: 'ver-old',
      actualVersionId: 'ver-new',
    });

    const formatted = formatSolutionCatalogValidationReport(report);
    expect(formatted).toContain('[FAIL]');
    expect(formatted).toContain('[republished-case]');
    expect(formatted).toContain('version_mismatch');
    expect(formatted).toContain('ver-old');
    expect(formatted).toContain('ver-new');
  });

  it('reports scenario_not_public when a scenario is switched to private', async () => {
    const config = JSON.stringify([
      { key: 'private-case', scenarioId: 'scen-102', versionId: 'ver-102', languages: ['ko'] },
    ]);
    const fixture = healthyFixture('private-case', 'scen-102', 'ver-102', ['ko']);
    fixture.scenario!.isPublic = false;

    const report = await validateSolutionCatalog(makeSource({ 'scen-102': fixture }), config);
    expect(report.ok).toBe(false);
    expect(report.issues).toEqual([
      expect.objectContaining({
        code: 'scenario_not_public',
        key: 'private-case',
        scenarioId: 'scen-102',
      }),
    ]);
  });

  it('reports translation_missing for missing or blank-titled locales', async () => {
    const config = JSON.stringify([
      { key: 'i18n-gap', scenarioId: 'scen-103', versionId: 'ver-103', languages: ['ko', 'en', 'zh', 'ja'] },
    ]);
    const fixture = healthyFixture('i18n-gap', 'scen-103', 'ver-103', ['ko', 'en']);
    fixture.translations!.push({ locale: 'zh', title: '   ' });

    const report = await validateSolutionCatalog(makeSource({ 'scen-103': fixture }), config);
    expect(report.ok).toBe(false);
    expect(report.issues).toEqual([
      expect.objectContaining({
        code: 'translation_missing',
        key: 'i18n-gap',
        scenarioId: 'scen-103',
        missingLocales: ['zh', 'ja'],
      }),
    ]);
  });

  it('reports all simultaneous issues for a single entry and keeps healthy entries counted separately', async () => {
    const config = JSON.stringify([
      { key: 'healthy-case', scenarioId: 'scen-201', versionId: 'ver-201', languages: ['ko', 'en'] },
      { key: 'broken-case', scenarioId: 'scen-202', versionId: 'ver-old', languages: ['ko', 'en', 'ja'] },
    ]);
    const broken = healthyFixture('broken-case', 'scen-202', 'ver-latest', ['ko']);
    broken.scenario!.isPublic = false;
    broken.scenario!.isDeleted = true;
    broken.scenario!.contentxScenarioKey = 'wrong-key';
    broken.scenario!.contentxPackageId = 'wrong-package';

    const report = await validateSolutionCatalog(
      makeSource({
        'scen-201': healthyFixture('healthy-case', 'scen-201', 'ver-201', ['ko', 'en']),
        'scen-202': broken,
      }),
      config,
    );

    expect(report.ok).toBe(false);
    expect(report.totalEntries).toBe(2);
    expect(report.validEntries).toBe(1);
    expect(report.invalidEntries).toBe(1);
    expect(report.issues.map((i) => i.code)).toEqual([
      'scenario_deleted',
      'scenario_not_public',
      'scenario_key_mismatch',
      'scenario_package_mismatch',
      'version_mismatch',
      'translation_missing',
    ]);
    expect(report.issues.every((i) => i.key === 'broken-case')).toBe(true);
  });

  it('reports scenario_not_found and published_version_missing', async () => {
    const config = JSON.stringify([
      { key: 'missing-scenario', scenarioId: 'scen-404', versionId: 'ver-404', languages: ['ko'] },
      { key: 'no-published', scenarioId: 'scen-405', versionId: 'ver-405', languages: ['ko'] },
    ]);
    const noPub = healthyFixture('no-published', 'scen-405', 'ver-405', ['ko']);
    noPub.version = undefined;

    const report = await validateSolutionCatalog(makeSource({ 'scen-405': noPub }), config);
    expect(report.ok).toBe(false);
    expect(report.invalidEntries).toBe(2);
    expect(report.issues.map((i) => ({ key: i.key, code: i.code }))).toEqual([
      { key: 'missing-scenario', code: 'scenario_not_found' },
      { key: 'no-published', code: 'published_version_missing' },
    ]);
  });

  it('reports config-level and schema-level errors clearly', async () => {
    const emptySource = makeSource({});

    expect((await validateSolutionCatalog(emptySource, undefined)).issues[0].code).toBe('config_missing');
    expect((await validateSolutionCatalog(emptySource, '{invalid')).issues[0].code).toBe('config_invalid_json');
    expect((await validateSolutionCatalog(emptySource, '{}')).issues[0].code).toBe('config_invalid_format');

    const malformed = JSON.stringify([
      { key: 'bad-lang', scenarioId: 'scen-301', versionId: 'ver-301', languages: ['fr'] },
      { key: 'dup-key', scenarioId: 'scen-302', versionId: 'ver-302', languages: ['ko'] },
      { key: 'dup-key', scenarioId: 'scen-303', versionId: 'ver-303', languages: ['ko'] },
    ]);
    const report = await validateSolutionCatalog(
      makeSource({
        'scen-302': healthyFixture('dup-key', 'scen-302', 'ver-302', ['ko']),
      }),
      malformed,
    );
    expect(report.ok).toBe(false);
    expect(report.validEntries).toBe(1);
    expect(report.invalidEntries).toBe(2);
    expect(report.issues.map((i) => ({ key: i.key, code: i.code }))).toEqual([
      { key: 'bad-lang', code: 'entry_invalid' },
      { key: 'dup-key', code: 'duplicate_key' },
    ]);
  });
});

describe('validateSolutionCatalog CLI helpers', () => {
  it('parses CLI flags and validates approvals loaded from a file', async () => {
    expect(parseValidateSolutionCatalogArgs(['--json', '--file', 'approvals.json'])).toEqual({
      json: true,
      filePath: 'approvals.json',
    });
    expect(() => parseValidateSolutionCatalogArgs(['--file'])).toThrow();

    const dir = await mkdtemp(join(tmpdir(), 'solution-catalog-test-'));
    try {
      const filePath = join(dir, 'approvals.json');
      await writeFile(
        filePath,
        JSON.stringify([
          { key: 'cli-case', scenarioId: 'scen-901', versionId: 'ver-901', languages: ['ko', 'en'] },
        ]),
        'utf8',
      );
      const report = await runSolutionCatalogValidation(
        makeSource({
          'scen-901': healthyFixture('cli-case', 'scen-901', 'ver-901', ['ko', 'en']),
        }),
        { json: false, filePath },
        undefined,
      );
      expect(report.ok).toBe(true);
      expect(report.validEntries).toBe(1);
      expect(formatSolutionCatalogValidationReport(report)).toContain('[PASS]');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
