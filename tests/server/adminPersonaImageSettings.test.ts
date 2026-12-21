import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const state = vi.hoisted(() => ({
  storage: {
    getAllCompanies: vi.fn(),
    getOperatorAssignmentsByUser: vi.fn(),
    getCompany: vi.fn(),
    canOperatorManageCompany: vi.fn(),
    getCompanyPersonaImageSettings: vi.fn(),
    upsertCompanyPersonaImageSettings: vi.fn(),
    deleteCompanyPersonaImageSettings: vi.fn(),
  },
  saveCompanyPersonaImage: vi.fn(),
}));

vi.mock("../../server/storage", () => ({ storage: state.storage }));
vi.mock("../../server/services/mediaStorage", () => ({
  mediaStorage: { saveCompanyPersonaImage: state.saveCompanyPersonaImage },
}));

import createAdminPersonaImageSettingsRouter from "../../server/routes/adminPersonaImageSettings";

function makeApp() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use(createAdminPersonaImageSettingsRouter((req: any, _res: any, next: any) => {
    req.user = {
      id: req.headers["x-user-id"] ?? "admin-1",
      role: req.headers["x-role"] ?? "admin",
    };
    next();
  }));
  return app;
}

describe("company persona image settings routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.storage.getAllCompanies.mockResolvedValue([{ id: "company-1", name: "Global Group" }]);
    state.storage.getOperatorAssignmentsByUser.mockResolvedValue([]);
    state.storage.getCompany.mockResolvedValue({ id: "company-1", name: "Global Group" });
    state.storage.canOperatorManageCompany.mockResolvedValue(false);
    state.storage.getCompanyPersonaImageSettings.mockResolvedValue(undefined);
    state.storage.upsertCompanyPersonaImageSettings.mockImplementation(async (companyId, data) => ({
      id: "settings-1",
      companyId,
      ...data,
    }));
    state.saveCompanyPersonaImage.mockResolvedValue({
      imagePath: "personas/estj/company/company-1/male/neutral.webp",
      thumbnailPath: "personas/estj/company/company-1/male/neutral-thumb.webp",
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("lists company settings targets for admins", async () => {
    const response = await request(makeApp())
      .get("/api/admin/persona-image-companies")
      .set("x-role", "admin");

    expect(response.status).toBe(200);
    expect(response.body).toEqual([{ id: "company-1", name: "Global Group" }]);
  });

  it("saves a validated company-level template policy", async () => {
    const response = await request(makeApp())
      .put("/api/admin/companies/company-1/persona-image-settings")
      .set("x-role", "admin")
      .send({
        defaultTemplateKey: "en",
        languageTemplateMap: { ko: "ko" },
        personaOverrides: {},
      });

    expect(response.status).toBe(200);
    expect(state.storage.upsertCompanyPersonaImageSettings).toHaveBeenCalledWith("company-1", {
      defaultTemplateKey: "en",
      languageTemplateMap: { ko: "ko" },
      personaOverrides: {},
      updatedBy: "admin-1",
    });
  });

  it("denies company-scoped settings to an operator without company delegation", async () => {
    const response = await request(makeApp())
      .get("/api/admin/companies/company-1/persona-image-settings")
      .set("x-role", "operator");

    expect(response.status).toBe(403);
    expect(state.storage.getCompanyPersonaImageSettings).not.toHaveBeenCalled();
  });

  it("allows company image uploads only after company delegation is checked", async () => {
    state.storage.canOperatorManageCompany.mockResolvedValue(true);

    const response = await request(makeApp())
      .post("/api/admin/companies/company-1/persona-image-settings/upload")
      .set("x-role", "operator")
      .send({
        personaId: "estj",
        gender: "male",
        emotion: "중립",
        imageData: "data:image/png;base64,AA==",
      });

    expect(response.status).toBe(200);
    expect(state.storage.canOperatorManageCompany).toHaveBeenCalledWith("admin-1", "company-1");
    expect(state.saveCompanyPersonaImage).toHaveBeenCalledWith(
      "data:image/png;base64,AA==",
      "company-1",
      "estj",
      "중립",
      "male",
    );
  });
});
