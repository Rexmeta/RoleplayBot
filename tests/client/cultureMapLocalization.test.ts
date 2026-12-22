import { describe, expect, it } from "vitest";
import { localizeCultureProfile } from "../../shared/cultureMapLocalization";
import { matchesCultureProfile } from "../../shared/cultureComparison";
import { countryCultureSeedProfiles } from "../../server/services/cultureMap/dataset";
import { organizationCultureSeedProfiles } from "../../server/services/cultureMap/organizationDataset";
import { cultureProfileInputSchema, SYSTEM_CULTURE_OWNER_ID } from "../../shared/cultureMap";

const hangul = /[가-힣]/;
const seeds = [...countryCultureSeedProfiles, ...organizationCultureSeedProfiles];

describe("culture profile localization", () => {
  it("shows every built-in profile without Korean in English, leaving stored content untouched", () => {
    for (const { content } of seeds) {
      const before = JSON.stringify(content);
      const { origin: _verbatimRecord, ...shown } = localizeCultureProfile({ ...content, ownerId: SYSTEM_CULTURE_OWNER_ID }, "en");
      expect(JSON.stringify(shown)).not.toMatch(hangul);
      expect(JSON.stringify(content)).toBe(before);
      expect(localizeCultureProfile(content, "ko")).toEqual(content);
    }
  });

  it("translates copies of built-in profiles and keeps user-written text", () => {
    const { content } = countryCultureSeedProfiles[0];
    expect(localizeCultureProfile({ ...content, name: `${content.name} (복제)` }, "en").name).toBe("South Korea (copy)");
    expect(localizeCultureProfile({ ...content, name: "우리 팀" }, "en").name).toBe("우리 팀");
    expect(localizeCultureProfile({ name: "대한민국", country: "미국" }, "en")).toMatchObject({ name: "대한민국", country: "미국" });
  });

  it("uses optional per-language fields with base fallback, and searches them", () => {
    const custom = cultureProfileInputSchema.parse({
      name: "우리 팀", country: "한국 지사", region: "", description: "설명", sources: [],
      dimensions: countryCultureSeedProfiles[0].content.dimensions,
      translations: { en: { name: "Our team", description: "" } },
    });
    expect(localizeCultureProfile(custom, "en")).toMatchObject({ name: "Our team", country: "한국 지사", description: "설명" });
    expect(localizeCultureProfile(custom, "zh").name).toBe("Our team");
    expect(localizeCultureProfile(custom, "ko").name).toBe("우리 팀");
    const profile = { ...custom, id: "1", ownerId: "u", version: 1, createdAt: "", updatedAt: "" };
    expect(matchesCultureProfile(profile, { search: "our team" })).toBe(true);
  });
});
