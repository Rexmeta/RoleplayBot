import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  getAllCategories: vi.fn(), getCategory: vi.fn(), getOrganization: vi.fn(), getAllOrganizations: vi.fn(), getAllCompanies: vi.fn(),
  getCategoryTranslationsByLocale: vi.fn(), getOrganizationTranslationsByLocale: vi.fn(),
  upsertOrganizationTranslation: vi.fn(), upsertCategoryTranslation: vi.fn(), deleteCategoryTranslation: vi.fn(),
}));
vi.mock("../../server/storage", () => ({ storage }));
vi.mock("../../server/storage/db", () => ({ db: { select: () => ({ from: () => ({ where: async () => [] }) }) } }));
vi.mock("../../server/services/fileManager", () => ({ fileManager: { getScenarioCountsByCategory: async () => new Map() } }));
vi.mock("../../server/services/aiServiceFactory", () => ({ getAIServiceForFeature: vi.fn() }));

import createAdminOrganizationsRouter from "../../server/routes/adminOrganizations";
import createTranslationsRouter from "../../server/routes/translations";

function app(user: Record<string, unknown> = { role: "admin" }) {
  const server = express();
  server.use(express.json());
  const authenticated = (req: any, _res: any, next: any) => { req.user = user; next(); };
  server.use(createAdminOrganizationsRouter(authenticated));
  server.use(createTranslationsRouter(authenticated));
  server.use((error: any, _req: any, res: any, _next: any) => res.status(error.status ?? error.statusCode ?? 500).json({ message: error.message }));
  return server;
}

beforeEach(() => {
  vi.resetAllMocks();
  const category = { id: "c1", name: "영업", description: "영업 교육", organizationId: "o1" };
  storage.getAllCategories.mockResolvedValue([category]);
  storage.getCategory.mockResolvedValue(category);
  storage.getOrganization.mockResolvedValue({ id: "o1", name: "본부", companyId: "co1" });
  storage.getAllOrganizations.mockResolvedValue([{ id: "o1", name: "본부", description: null, companyId: "co1" }]);
  storage.getAllCompanies.mockResolvedValue([]);
  storage.getCategoryTranslationsByLocale.mockResolvedValue([{ categoryId: "c1", name: "Sales", description: null }]);
  storage.getOrganizationTranslationsByLocale.mockResolvedValue([{ organizationId: "o1", name: "Head office", description: null }]);
  storage.upsertOrganizationTranslation.mockImplementation(async value => value);
  storage.upsertCategoryTranslation.mockImplementation(async value => value);
});

describe("organization and category language overlay", () => {
  it("returns authored content without lang and translated names with it", async () => {
    expect((await request(app()).get("/api/categories")).body[0].name).toBe("영업");
    const localized = (await request(app()).get("/api/categories?lang=en")).body[0];
    expect(localized).toMatchObject({ name: "Sales", baseName: "영업", description: "영업 교육" });
  });

  it("localizes the admin lists including the nested organization name", async () => {
    const [category] = (await request(app()).get("/api/admin/categories?lang=en")).body;
    expect(category.organization.name).toBe("Head office");
    const [organization] = (await request(app()).get("/api/admin/organizations?lang=en")).body;
    expect(organization).toMatchObject({ name: "Head office", baseName: "본부" });
  });

  it("localizes the sign-up list without exposing other fields or inactive records", async () => {
    storage.getAllOrganizations.mockResolvedValue([
      { id: "o1", name: "본부", description: "내부 설명", companyId: "co1", isActive: true },
      { id: "o2", name: "폐지 조직", companyId: "co1", isActive: false },
    ]);
    storage.getAllCompanies.mockResolvedValue([{ id: "co1", name: "회사", isActive: true }, { id: "co2", name: "비활성", isActive: false }]);
    expect((await request(app()).get("/api/public/companies")).body).toEqual([{ id: "co1", name: "회사" }]);
    expect((await request(app()).get("/api/public/organizations?companyId=co1&lang=en")).body)
      .toEqual([{ id: "o1", name: "Head office", companyId: "co1" }]);
    expect((await request(app()).get("/api/public/organizations?companyId=co1")).body[0].name).toBe("본부");
  });

  it("stores translations with the detected source language", async () => {
    await request(app()).put("/api/admin/organizations/o1/translations/en").send({ name: " Head office " }).expect(200);
    expect(storage.upsertOrganizationTranslation).toHaveBeenCalledWith({ organizationId: "o1", locale: "en", sourceLocale: "ko", name: "Head office", description: null });
    await request(app()).put("/api/admin/organizations/o1/translations/fr").send({ name: "x" }).expect(400);
  });

  it("rejects operators outside their scope", async () => {
    const outsider = app({ role: "operator", assignedCompanyId: "other" });
    await request(outsider).put("/api/admin/organizations/o1/translations/en").send({ name: "x" }).expect(403);
    await request(outsider).put("/api/admin/categories/c1/translations/en").send({ name: "x" }).expect(403);
    await request(outsider).delete("/api/admin/categories/c1/translations/en").expect(403);
    expect(storage.upsertOrganizationTranslation).not.toHaveBeenCalled();
    expect(storage.upsertCategoryTranslation).not.toHaveBeenCalled();
    expect(storage.deleteCategoryTranslation).not.toHaveBeenCalled();
  });
});
