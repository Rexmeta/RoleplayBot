import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ko from "@/locales/ko.json";
import en from "@/locales/en.json";
import ja from "@/locales/ja.json";
import zh from "@/locales/zh.json";

const locales = { ko, en, ja, zh };
const src = path.resolve(process.cwd(), "client/src");

const entries = [
  "pages/system-admin.tsx",
  "pages/admin-dashboard.tsx",
  "pages/ParticipantHistory.tsx",
  "components/admin/OperatorOrganizationManager.tsx",
  "components/CompanyOrganizationManager.tsx",
];
const followed = /components\/(admin\/|LanguageManager|HierarchyTreeManager)|lib\/liveAvatarBlockers/;

function discoverFiles(): string[] {
  const visited = new Set<string>();
  const queue = entries.map((entry) => path.join(src, entry));
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const match of fs.readFileSync(current, "utf8").matchAll(/(?:from\s+|import\(\s*)['"]([^'"]+)['"]/g)) {
      const specifier = match[1];
      const base = specifier.startsWith("@/")
        ? path.join(src, specifier.slice(2))
        : specifier.startsWith(".") ? path.resolve(path.dirname(current), specifier) : null;
      if (!base) continue;
      const target = ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]
        .map((suffix) => base + suffix)
        .find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
      if (target && followed.test(target)) queue.push(target);
    }
  }
  return [...visited];
}

const lookup = (resource: unknown, key: string): unknown =>
  key.split(".").reduce<any>((value, part) => value?.[part], resource);

const variables = (text: string) =>
  [...new Set([...text.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((match) => match[1]))].sort();

function leafKeys(value: unknown, prefix: string): string[] {
  if (typeof value === "string") return [prefix];
  return Object.entries(value as Record<string, unknown>)
    .flatMap(([key, child]) => leafKeys(child, `${prefix}.${key}`));
}

describe("system admin and operator screen translations", () => {
  const files = discoverFiles();
  const referenced = files.flatMap((file) =>
    [...fs.readFileSync(file, "utf8").matchAll(/\b(?:i18n\.)?t\(\s*['"]([\w.-]+)['"]/g)].map((match) => match[1]));
  // The default quota unit is intentionally empty in some languages.
  const allowEmptyKeys = new Set(["admin.contentManagement.common.defaultUnit"]);
  const keys = [...new Set([
    ...referenced,
    ...leafKeys(ko.adminConsole, "adminConsole"),
    ...leafKeys(ko.liveAvatar.blockers, "liveAvatar.blockers"),
    ...leafKeys(ko.liveAvatar.blockerDescriptions, "liveAvatar.blockerDescriptions"),
  ])].filter((key) => !allowEmptyKeys.has(key));

  it("covers the admin screens", () => {
    expect(files.length).toBeGreaterThan(20);
    expect(keys.length).toBeGreaterThan(500);
  });

  it.each(Object.entries(locales))("has every key with matching variables and no Hangul leaks (%s)", (locale, resource) => {
    const problems: string[] = [];
    for (const key of keys) {
      const text = lookup(resource, key);
      if (typeof text !== "string" || !text.trim()) {
        problems.push(`missing: ${key}`);
        continue;
      }
      const korean = String(lookup(ko, key));
      if (variables(text).join() !== variables(korean).join()) problems.push(`variables: ${key}`);
      if (locale !== "ko" && /[가-힣]/.test(text)) problems.push(`Hangul: ${key}`);
    }
    expect(problems).toEqual([]);
  });
});
