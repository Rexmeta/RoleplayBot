import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import i18n from "../../client/src/lib/i18n";
import personaAdminTranslations from "../../client/src/locales/persona-admin";

const localizedAdminUiFiles = [
  "client/src/components/admin/PersonaManager.tsx",
  "client/src/components/admin/personaEditor/PersonaEditor.tsx",
  "client/src/components/admin/PersonaAvatarSettings.tsx",
  "client/src/components/admin/StockAvatarGallery.tsx",
  "client/src/components/admin/PersonaAvatarValidationPanel.tsx",
  "client/src/components/admin/PersonaAvatarCreationPanel.tsx",
  "client/src/components/admin/PersonaSeedLivePanel.tsx",
  "client/src/components/admin/PersonaSeedImagePreview.tsx",
  "client/src/components/admin/AnamAvatarTestPanel.tsx",
  "client/src/components/admin/avatarTest/AvatarTestPreflightView.tsx",
  "client/src/components/admin/avatarTest/AvatarTestSessionView.tsx",
  "client/src/components/admin/avatarTest/AvatarVoiceTestPanel.tsx",
  "client/src/components/admin/avatarTest/useAdminAvatarTest.ts",
  "client/src/components/admin/avatarTest/useAvatarTestConversation.ts",
  "client/src/components/admin/avatarTest/useAvatarTestRoom.ts",
  "client/src/components/chat/AvatarSessionTiming.tsx",
  "client/src/components/chat/ManagedAvatarRoom.tsx",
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
  it.each(["ko", "en", "ja", "zh"])("provides complete Persona admin translations in %s", async (language) => {
    await i18n.changeLanguage(language);
    const koreanKeys = Object.keys(personaAdminTranslations.ko);
    expect(Object.keys(personaAdminTranslations[language])).toEqual(koreanKeys);
    for (const key of koreanKeys) {
      const translated = i18n.getResource(language, "translation", key);
      expect(translated, key).toBe(personaAdminTranslations[language][key]);
      expect(translated, key).toBeTypeOf("string");
      if (language !== "ko") {
        expect(translated, key).not.toBe(personaAdminTranslations.ko[key]);
      }
    }
  });

  it.each(["ko", "en", "ja", "zh"])("provides translated admin persona editor copy in %s", async (language) => {
    await i18n.changeLanguage(language);
    const keys = [
      "admin.personaManager.newPersona",
      "admin.personaManager.editor.basicDescription",
      "admin.personaManager.editor.videoSection",
      "admin.personaManager.editor.publishSection",
      "admin.personaManager.editor.freeChatDescription",
      "admin.personaAvatar.displayTitle",
      "admin.personaAvatar.liveNotConnectedTitle",
      "admin.personaAvatar.voiceModel",
      "admin.personaAvatar.gallery.search",
    ];
    for (const key of keys) {
      const translated = i18n.getResource(language, "translation", key);
      expect(translated, key).toBeTypeOf("string");
      if (language !== "ko") {
        expect(translated, key).not.toBe(i18n.getResource("ko", "translation", key));
      }
    }
  });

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

  it.each(["ja", "zh"])("provides translated Culture Map navigation and editor copy in %s", async (language) => {
    await i18n.changeLanguage(language);
    const keys = [
      "cultureMap.workspace.profilesTab",
      "cultureMap.workspace.experimentTab",
      "cultureMap.form.sections.basic",
      "cultureMap.card.add",
      "cultureMap.actor.enabled",
      "cultureMap.experiment.title",
      "cultureMap.experiment.providerAcknowledgement",
      "admin.workspace.closeEditor",
    ];
    for (const key of keys) {
      const translated = i18n.getResource(language, "translation", key);
      expect(translated, key).toBeTypeOf("string");
      expect(translated, key).not.toBe(i18n.getResource("ko", "translation", key));
    }
  });
});
