// @vitest-environment happy-dom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const invalidateQueriesMock = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(async () => ({ json: async () => ({}) })),
  queryClient: { invalidateQueries: invalidateQueriesMock },
}));

const orgs = [{
  id: "org-1",
  name: "글로벌 본부",
  company: { id: "company-1", name: "글로벌 그룹" },
}];
const companies = [{ id: "company-1", name: "글로벌 그룹" }];
const settings = {
  id: "settings-1",
  defaultTemplateKey: null,
  languageTemplateMap: { en: "en" },
  personaOverrides: {},
  updatedAt: null,
};
const personas = [
  {
    id: "estj",
    mbti: "ESTJ",
    images: {
      base: "personas/estj/male/neutral.webp",
      male: { expressions: { 중립: "personas/estj/male/neutral.webp", 기쁨: "personas/estj/male/joy.webp" } },
      female: { expressions: { 중립: "personas/estj/female/neutral.webp" } },
      variants: {
        en: {
          male: { expressions: { 중립: "personas/estj/en/male/neutral.webp" } },
          female: { expressions: { 중립: "personas/estj/en/female/neutral.webp" } },
        },
      },
    },
  },
  {
    id: "enfp",
    mbti: "ENFP",
    images: {
      variants: {
        en: {
          male: { expressions: { 중립: "personas/enfp/en/male/neutral.webp" } },
          female: { expressions: { 중립: "personas/enfp/en/female/neutral.webp" } },
        },
      },
    },
  },
];

vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => {
    if (queryKey[0] === "/api/admin/organizations" && (queryKey.length === 1 || queryKey[1] === "localized")) {
      return { data: orgs, isLoading: false };
    }
    if (queryKey[0] === "/api/admin/persona-image-companies") {
      return { data: companies, isLoading: false };
    }
    if (queryKey[0] === "/api/admin/personas") return { data: personas, isLoading: false };
    if (queryKey[2] === "persona-image-settings") {
      return { data: settings, isLoading: false };
    }
    return { data: [], isLoading: false };
  },
  useMutation: () => ({ isPending: false, mutate: vi.fn() }),
}));

import { OrganizationPersonaImageManager } from "../../client/src/components/admin/OrganizationPersonaImageManager";

describe("OrganizationPersonaImageManager language image preview", () => {
  afterEach(() => cleanup());

  it("shows language thumbnail groups and opens the selected language image set", () => {
    render(<OrganizationPersonaImageManager />);

    expect(screen.getByTestId("button-preview-language-ko")).toBeTruthy();
    expect(screen.getByTestId("button-preview-language-en")).toBeTruthy();
    fireEvent.click(screen.getByTestId("button-preview-language-en"));

    expect(screen.getByText("영어 (en) 이미지 상세")).toBeTruthy();
    expect(screen.getByText("전체 페르소나 대표 이미지")).toBeTruthy();
    expect(screen.getByText("ENFP · enfp")).toBeTruthy();
    expect(screen.getAllByText("남성").length).toBeGreaterThan(0);
    expect(screen.getAllByText("여성").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "ESTJ 남성 대표 이미지 원본 열기" })).toBeTruthy();
    expect(screen.getByText("기쁨")).toBeTruthy();
  });
});
