import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  storage: {
    getMbtiPersona: vi.fn(),
    getOrganizationPersonaImageSettings: vi.fn(),
    getCompanyPersonaImageSettings: vi.fn(),
    getOrganization: vi.fn(),
  },
}));

vi.mock("../../server/storage", () => ({ storage: state.storage }));

import {
  isConventionPersonaPortrait,
  resolvePersonaForRuntime,
  applyPersonaDisplayName,
} from "../../server/services/personaImageResolver";

const images = {
  base: "personas/estj/male/neutral.webp",
  male: { expressions: { 중립: "personas/estj/male/neutral.webp" } },
  variants: {
    en: {
      base: "personas/estj/templates/en/male/neutral.webp",
      male: { expressions: { 중립: "personas/estj/templates/en/male/neutral.webp" } },
    },
    zh: {
      base: "personas/estj/templates/zh/male/neutral.webp",
      male: { expressions: { 중립: "personas/estj/templates/zh/male/neutral.webp" } },
    },
  },
};

describe("persona image runtime company inheritance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.storage.getMbtiPersona.mockResolvedValue({ images });
    state.storage.getOrganization.mockResolvedValue({ id: "org-1", companyId: "company-1" });
    state.storage.getCompanyPersonaImageSettings.mockResolvedValue({
      defaultTemplateKey: "en",
      languageTemplateMap: {},
      personaOverrides: {},
    });
    state.storage.getOrganizationPersonaImageSettings.mockResolvedValue(undefined);
  });

  it("uses the company template as the baseline for a child organization", async () => {
    const resolved = await resolvePersonaForRuntime(
      { mbti: "ESTJ", gender: "male", image: "personas/estj/male/neutral.webp" },
      { organizationId: "org-1", language: "ko" },
    );

    expect(resolved.image).toBe("personas/estj/templates/en/male/neutral.webp");
    expect(resolved.imageTemplateKey).toBe("en");
    expect(state.storage.getCompanyPersonaImageSettings).toHaveBeenCalledWith("company-1");
  });

  it("lets organization settings override the inherited company template", async () => {
    state.storage.getOrganizationPersonaImageSettings.mockResolvedValue({
      defaultTemplateKey: "zh",
      languageTemplateMap: {},
      personaOverrides: {},
    });

    const resolved = await resolvePersonaForRuntime(
      { mbti: "ESTJ", gender: "male", image: "personas/estj/male/neutral.webp" },
      { organizationId: "org-1", language: "ko" },
    );

    expect(resolved.image).toBe("personas/estj/templates/zh/male/neutral.webp");
    expect(resolved.imageTemplateKey).toBe("zh");
  });

  it("accepts company-scoped custom images as derived persona portraits", () => {
    expect(isConventionPersonaPortrait("personas/estj/company/company-1/male/neutral.webp")).toBe(true);
  });

  it("keeps the Korean default set for Korean users even when an English set exists", async () => {
    state.storage.getCompanyPersonaImageSettings.mockResolvedValue(undefined);
    state.storage.getOrganizationPersonaImageSettings.mockResolvedValue({
      defaultTemplateKey: null,
      languageTemplateMap: { en: "en", ko: "ko" },
      personaOverrides: {},
    });

    const ko = await resolvePersonaForRuntime(
      { mbti: "ESTJ", gender: "male", image: "personas/estj/male/neutral.webp" },
      { organizationId: "org-1", language: "ko" },
    );
    const en = await resolvePersonaForRuntime(
      { mbti: "ESTJ", gender: "male", image: "personas/estj/male/neutral.webp" },
      { organizationId: "org-1", language: "en" },
    );

    expect(ko.image).toBe("personas/estj/male/neutral.webp");
    expect(en.image).toBe("personas/estj/templates/en/male/neutral.webp");
  });

  it("shows the English name outside the local language", () => {
    const p = { name: "김서연", nameEn: "Seoyeon Kim" };
    expect(applyPersonaDisplayName(p, "en", "ko").name).toBe("Seoyeon Kim");
    expect(applyPersonaDisplayName(p, "en", "ko").localName).toBe("김서연");
    expect(applyPersonaDisplayName(p, "ko", "ko").name).toBe("김서연");
    expect(applyPersonaDisplayName({ name: "김서연" }, "en", "ko").name).toBe("김서연");
  });
});
