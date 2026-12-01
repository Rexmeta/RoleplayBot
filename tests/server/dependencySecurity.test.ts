import { describe, expect, it } from "vitest";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import { globSync } from "glob";
import ko from "../../client/src/locales/ko.json";
import en from "../../client/src/locales/en.json";
import ja from "../../client/src/locales/ja.json";
import zh from "../../client/src/locales/zh.json";

describe("dependency security regressions", () => {
  it("does not corrupt inherited built-ins when deeply merging translations", async () => {
    const i18n = createInstance();
    await i18n.init({ lng: "en", resources: { en: { translation: {} } } });
    const builtin = Object.prototype.hasOwnProperty;
    const originalCall = Object.getOwnPropertyDescriptor(builtin, "call");

    try {
      i18n.addResourceBundle(
        "en", "translation", { hasOwnProperty: { call: "corrupted" } }, true, true,
      );
      expect(builtin.call({}, "test")).toBe(false);
      expect(Object.getOwnPropertyDescriptor(builtin, "call")).toEqual(originalCall);
    } finally {
      // Keep a failed regression from corrupting the remaining test process.
      if (originalCall) Object.defineProperty(builtin, "call", originalCall);
      else Reflect.deleteProperty(builtin, "call");
    }
  });

  it("rejects amplified ignore patterns as well as search patterns", () => {
    const payload = Array.from({ length: 14 }, (_, i) => `**/../x${i}/y${i}`).join("/");
    expect(() => globSync(payload, { platform: "posix" })).toThrow(RangeError);
    expect(() => globSync("*", { ignore: [payload], platform: "posix" })).toThrow(RangeError);
  });

  it("still applies ordinary glob ignore patterns", () => {
    expect(globSync("package*.json", { ignore: ["package-lock.json"] })).toEqual(["package.json"]);
  });

  it("preserves the React integration and all four application languages", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      lng: "ko",
      fallbackLng: "ko",
      interpolation: { escapeValue: false },
      resources: {
        ko: { translation: ko }, en: { translation: en },
        ja: { translation: ja }, zh: { translation: zh },
      },
    });
    for (const [language, expected] of [
      ["ko", "취소"], ["en", "Cancel"], ["ja", "キャンセル"], ["zh", "取消"],
    ]) {
      await i18n.changeLanguage(language);
      expect(i18n.t("common.cancel")).toBe(expected);
    }
    await i18n.changeLanguage("unsupported");
    expect(i18n.t("common.cancel")).toBe("취소");
  });
});
