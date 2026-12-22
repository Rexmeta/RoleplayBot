import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ko from "@/locales/ko.json";
import en from "@/locales/en.json";
import ja from "@/locales/ja.json";
import zh from "@/locales/zh.json";
import i18n from "@/lib/i18n";

const locales = { ko, en, ja, zh };

function resolveLocalImport(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) {
    base = path.resolve(process.cwd(), "client/src", specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(fromFile), specifier);
  } else {
    return null;
  }
  const candidates = ["", ".tsx", ".ts", "/index.tsx", "/index.ts"];
  for (const suffix of candidates) {
    const candidate = `${base}${suffix}`;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function discoverMountedAdminFiles(): string[] {
  const entry = path.resolve(process.cwd(), "client/src/pages/admin-management.tsx");
  const visited = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const source = fs.readFileSync(current, "utf8");
    for (const match of source.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)) {
      const target = resolveLocalImport(current, match[1]);
      if (
        target &&
        (target.includes(`${path.sep}components${path.sep}admin${path.sep}`) ||
          target.includes(`${path.sep}pages${path.sep}admin-management`))
      ) {
        queue.push(target);
      }
    }
  }
  return [...visited].sort();
}

function getPath(object: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((value, part) => {
    if (!value || typeof value !== "object" || !(part in value)) return undefined;
    return (value as Record<string, unknown>)[part];
  }, object);
}

function flatten(value: unknown, prefix = ""): Map<string, string> {
  const result = new Map<string, string>();
  if (typeof value === "string") {
    result.set(prefix, value);
  } else if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (key.includes(".")) {
        throw new Error(`Locale key segment must not contain '.': ${prefix ? `${prefix}.${key}` : key}`);
      }
      const nested = flatten(child, prefix ? `${prefix}.${key}` : key);
      nested.forEach((text, nestedKey) => result.set(nestedKey, text));
    }
  }
  return result;
}

const contentManagementSubtrees = Object.keys(ko.admin.contentManagement);
const additionalContentNamespaces = [
  "admin.personaTranslationEditor",
  "orgCategoryTree",
] as const;

const allowEmptyKeys = new Set(["admin.contentManagement.common.defaultUnit"]);

describe("content management translations", () => {
  it("provides identical keys, non-empty strings, interpolation variables, and no Hangul leaks in non-Korean locales", () => {
    const roots = [
      ...contentManagementSubtrees.map((sub) => `admin.contentManagement.${sub}`),
      ...additionalContentNamespaces,
    ];
    for (const rootPath of roots) {
      const baseline = flatten(getPath(ko, rootPath));
      expect(baseline.size, `Korean ${rootPath} must not be empty`).toBeGreaterThan(0);
      for (const [locale, resource] of Object.entries(locales)) {
        const translated = flatten(getPath(resource, rootPath));
        expect([...translated.keys()].sort(), `${locale} keys for ${rootPath}`).toEqual([...baseline.keys()].sort());
        for (const [entryKey, koreanText] of baseline) {
          const fullKey = entryKey ? `${rootPath}.${entryKey}` : rootPath;
          const text = translated.get(entryKey) ?? "";
          expect(i18n.exists(fullKey, { lng: locale }), `${locale} i18n.exists(${fullKey})`).toBe(true);
          if (!allowEmptyKeys.has(fullKey)) {
            expect(text.trim().length, `${locale} empty string for ${fullKey}`).toBeGreaterThan(0);
          }
          const variables = (value: string) => [...value.matchAll(/\{\{(.*?)\}\}/g)].map((m) => m[1]).sort();
          expect(variables(text), `${locale} interpolation variables for ${fullKey}`).toEqual(
            variables(koreanText),
          );
          if (locale !== "ko") {
            expect(text, `${locale} Hangul leak at ${fullKey}`).not.toMatch(/[가-힣]/);
          }
        }
      }
    }
  });

  it("defines every statically referenced translation key across all mounted admin-management files in all locales", () => {
    const mountedFiles = discoverMountedAdminFiles();
    expect(mountedFiles.length).toBeGreaterThan(25);
    const references = new Set<string>();
    const keyLiteralPattern =
      /['"]((?:admin\.contentManagement|admin\.personaTranslationEditor|admin\.scenarioTranslation|admin\.fewShot|admin\.stateMachine|admin\.aiScenarioGenerator|orgCategoryTree|difficultySettings)\.[A-Za-z0-9_.-]+)['"]/g;
    const tCallPattern = /\b(?:i18n\.)?t\(\s*['"]((?:admin|common|orgCategoryTree|difficultySettings)\.[A-Za-z0-9_.-]+)['"]/g;

    for (const file of mountedFiles) {
      const source = fs.readFileSync(file, "utf8");
      for (const match of source.matchAll(tCallPattern)) {
        references.add(match[1]);
      }
      for (const match of source.matchAll(keyLiteralPattern)) {
        if (!match[1].endsWith(".")) {
          references.add(match[1]);
        }
      }
    }

    expect(references.size).toBeGreaterThan(100);
    for (const [locale, resource] of Object.entries(locales)) {
      const missing = [...references].filter((key) => {
        const value = getPath(resource, key);
        if (typeof value !== "string") return true;
        return !allowEmptyKeys.has(key) && value.trim().length === 0;
      });
      expect(missing, `${locale} is missing referenced translation keys`).toEqual([]);
    }
  });

  it("switches representative management labels to the selected language", async () => {
    const examples = {
      ko: ["시나리오", "루브릭", "직접 입력", "요청을 완료하지 못했습니다.", "맞춤 아바타 생성"],
      en: ["Scenarios", "Rubric", "Enter manually", "The request could not be completed.", "Create custom avatar"],
      ja: ["シナリオ", "ルーブリック", "手動入力", "リクエストを完了できませんでした。", "カスタムアバター作成"],
      zh: ["场景", "评分标准", "手动输入", "无法完成请求。", "创建自定义数字人"],
    } as const;
    const keys = [
      "admin.contentManagement.workspace.sections.scenarios.label",
      "admin.contentManagement.evaluation.editor.rubric",
      "admin.contentManagement.evaluation.fewShot.manualEntry",
      "admin.contentManagement.common.requestFailed",
      "admin.contentManagement.persona.avatarCreation.title",
    ];
    for (const [locale, expected] of Object.entries(examples)) {
      await i18n.changeLanguage(locale);
      expect(keys.map((key) => i18n.t(key)), `${locale} visible labels`).toEqual(expected);
    }
    await i18n.changeLanguage("ko");
  });
});
