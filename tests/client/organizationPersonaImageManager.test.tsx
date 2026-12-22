// @vitest-environment happy-dom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() =>
  vi.fn(async (method: string, url: string, body?: unknown) => ({
    ok: true,
    json: async () => {
      if (method === "GET" && url.includes("persona-image-settings")) {
        return {
          id: "setting-1",
          organizationId: "org-1",
          defaultTemplateKey: null,
          languageTemplateMap: { en: "en" },
          personaOverrides: {},
          updatedAt: "2026-01-01T00:00:00.000Z",
        };
      }
      return { success: true, ...(body as Record<string, unknown>) };
    },
  })),
);

const invalidateQueriesMock = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/queryClient", () => ({
  apiRequest: apiMock,
  queryClient: { invalidateQueries: invalidateQueriesMock },
}));
const MOCK_ORGS = [{
  id: "org-1",
  name: "글로벌 본부",
  code: "GLB",
  company: { id: "company-1", name: "글로벌 그룹", code: "GG" },
}];
const MOCK_COMPANIES = [{ id: "company-1", name: "글로벌 그룹", code: "GG" }];
const MOCK_PERSONAS = [
  {
    id: "estj",
    mbti: "ESTJ",
    gender: "male",
    images: {
      base: "personas/estj/male/neutral.webp",
      variants: {
        en: {
          base: "personas/estj/templates/en/male/neutral.webp",
          male: { expressions: { 중립: "personas/estj/templates/en/male/neutral.webp" } },
        },
      },
    },
  },
];
const MOCK_ORG_SETTINGS = {
  id: "setting-1",
  organizationId: "org-1",
  defaultTemplateKey: "en",
  languageTemplateMap: { ko: "ko" },
  personaOverrides: {},
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const MOCK_EMPTY: unknown[] = [];

vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => {
    if (queryKey[0] === "/api/admin/persona-image-companies") {
      return { data: MOCK_COMPANIES, isLoading: false };
    }
    if (queryKey[0] === "/api/admin/organizations" && (queryKey.length === 1 || queryKey[1] === "localized")) {
      return { data: MOCK_ORGS, isLoading: false };
    }
    if (queryKey[0] === "/api/admin/personas") {
      return { data: MOCK_PERSONAS, isLoading: false };
    }
    if (queryKey[2] === "persona-image-settings") {
      return { data: MOCK_ORG_SETTINGS, isLoading: false };
    }
    return { data: MOCK_EMPTY, isLoading: false };
  },
  useMutation: (options: any) => ({
    isPending: false,
    mutate: async (value: unknown) => {
      const result = await options.mutationFn(value);
      await options.onSuccess?.(result);
    },
  }),
}));

import { OrganizationPersonaImageManager } from "@/components/admin/OrganizationPersonaImageManager";

describe("OrganizationPersonaImageManager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders organization template policy and saves settings via PUT", async () => {
    render(<OrganizationPersonaImageManager />);

    expect(screen.getByTestId("organization-persona-image-manager")).toBeTruthy();
    expect(screen.getByTestId("button-select-org-persona-estj")).toBeTruthy();

    fireEvent.click(screen.getByTestId("button-save-org-image-settings"));

    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "PUT",
        "/api/admin/organizations/org-1/persona-image-settings",
        expect.objectContaining({
          defaultTemplateKey: "en",
          languageTemplateMap: { ko: "ko" },
        }),
      );
    });
  });

  it("lets administrators save a company-level persona template policy", async () => {
    render(<OrganizationPersonaImageManager />);

    fireEvent.click(screen.getByTestId("select-persona-image-scope"));
    fireEvent.click(await screen.findByText("상위 회사"));
    expect(await screen.findByText("회사 기본 페르소나 템플릿")).toBeTruthy();

    fireEvent.click(screen.getByTestId("button-save-org-image-settings"));
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        "PUT",
        "/api/admin/companies/company-1/persona-image-settings",
        expect.objectContaining({
          defaultTemplateKey: "en",
          languageTemplateMap: { ko: "ko" },
        }),
      );
    });
  });
});
