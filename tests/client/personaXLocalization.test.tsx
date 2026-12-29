// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import i18n from "../../client/src/lib/i18n";
import personaX from "../../client/src/locales/persona-x";
import { genreLabel, personaXText } from "../../client/src/lib/personaXText";

const HANGUL = /[가-힣]/;
const placeholders = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort().join();

describe("PersonaX localization", () => {
  it("has a non-Korean translation with the same placeholders for every PersonaX string", () => {
    for (const language of ["en", "ja", "zh"] as const) {
      for (const [key, korean] of Object.entries(personaX.ko.personaX)) {
        const translated = personaX[language].personaX[key];
        expect(translated, `${language}.${key}`).toBeTruthy();
        expect(HANGUL.test(translated), `${language}.${key}: ${translated}`).toBe(false);
        expect(placeholders(translated), `${language}.${key}`).toBe(placeholders(korean));
      }
    }
  });

  it("follows the UI language and keeps custom genres as written", async () => {
    await i18n.changeLanguage("en");
    expect(personaXText("t13")).toBe("Recent chats");
    expect(genreLabel("로맨스")).toBe("Romance");
    expect(genreLabel("SF")).toBe("SF");
    expect(genreLabel("내 장르")).toBe("내 장르");
  });
});
