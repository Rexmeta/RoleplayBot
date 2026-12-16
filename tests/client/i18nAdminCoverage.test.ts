import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import i18n from "../../client/src/lib/i18n";

const localizedAdminUiFiles = [
  "client/src/components/HierarchyTreeManager.tsx",
  "client/src/components/ScenarioSelector.tsx",
  "client/src/components/admin/OrganizationCategoryTree.tsx",
  "client/src/components/admin/OperatorOrganizationManager.tsx",
  "client/src/pages/system-admin.tsx",
];

function getProductionSourceFiles(directory: string): string[] {
  return readdirSync(resolve(process.cwd(), directory), { withFileTypes: true }).flatMap((entry) => {
    const relativePath = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : getProductionSourceFiles(relativePath);
    }
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)
      ? [relativePath]
      : [];
  });
}

function getStaticTranslationKeys(source: string): string[] {
  const keys = new Set<string>();
  const patterns = [
    /(?:\bt|i18n\.t)\(\s*['"]([^'"]+)['"]/g,
    /(?:\bt|i18n\.t)\(\s*`([^`$]+)`/g,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source))) {
      if (!match[1].includes("${")) keys.add(match[1]);
    }
  }
  return [...keys];
}

describe("Japanese and Chinese administrator/operator UI translations", () => {
  it.each([
    ["ja-JP", "ja"],
    ["zh-CN", "zh"],
  ])("resolves the browser locale %s to the supported language %s", async (browserLocale, supportedLanguage) => {
    await i18n.changeLanguage(browserLocale);
    expect(i18n.resolvedLanguage).toBe(supportedLanguage);
  });

  it.each(["ja", "zh"])("provides every static translation key used by admin UI in %s", async (language) => {
    await i18n.changeLanguage(language);
    const missing = localizedAdminUiFiles.flatMap((file) => {
      const source = readFileSync(resolve(process.cwd(), file), "utf8");
      return getStaticTranslationKeys(source)
        .filter((key) => i18n.getResource(language, "translation", key) === undefined)
        .map((key) => `${file}: ${key}`);
    });

    expect(missing).toEqual([]);
  });

  it.each(["ja", "zh"])("provides every static translation key used by the frontend in %s", async (language) => {
    await i18n.changeLanguage(language);
    const missing = getProductionSourceFiles("client/src").flatMap((file) => {
      const source = readFileSync(resolve(process.cwd(), file), "utf8");
      return getStaticTranslationKeys(source)
        .filter((key) => i18n.getResource(language, "translation", key) === undefined)
        .map((key) => `${file}: ${key}`);
    });

    expect(missing).toEqual([]);
  });

  it.each(["ja", "zh"])("does not fall back to Korean for the hierarchy, operator, or system-admin labels in %s", async (language) => {
    await i18n.changeLanguage(language);
    const keys = [
      "hierarchy.title",
      "hierarchy.contentCount",
      "orgCategoryTree.title",
      "operatorOrg.title",
      "systemAdmin.openRouter.title",
      "systemAdmin.agentKeys.title",
      "scenario.inactiveOrgNotice",
    ];
    for (const key of keys) {
      expect(i18n.exists(key, { lng: language }), key).toBe(true);
      expect(i18n.getResource(language, "translation", key), key).not.toBeUndefined();
    }
  });
});
