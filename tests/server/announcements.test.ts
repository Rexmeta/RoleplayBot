import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  listAnnouncements: vi.fn(), markAnnouncementRead: vi.fn(), createAnnouncement: vi.fn(),
  updateAnnouncement: vi.fn(), deleteAnnouncement: vi.fn(),
}));
vi.mock("../../server/storage/announcements", () => store);
vi.mock("../../server/storage", () => ({ storage: {} }));

import createAnnouncementsRouter from "../../server/routes/announcements";

function app(role: string | null) {
  const server = express();
  server.use(express.json());
  server.use("/api/announcements", createAnnouncementsRouter((req: any, res: any, next: any) => {
    if (!role) return res.status(401).json({ message: "Unauthorized" });
    req.user = { id: "viewer", role };
    next();
  }));
  server.use((err: any, _req: any, res: any, _next: any) => res.status(err.status || 500).json({ message: err.message }));
  return request(server);
}
const input = { title: " 점검 안내 ", content: "내일 점검합니다." };

beforeEach(() => vi.resetAllMocks());

describe("announcement routes", () => {
  it("requires sign-in", async () => {
    await app(null).get("/api/announcements").expect(401);
    await app(null).post("/api/announcements/a1/read").expect(401);
  });

  it("lists and marks read for the signed-in user only", async () => {
    store.listAnnouncements.mockResolvedValue([{ id: "a1", read: false }]);
    store.markAnnouncementRead.mockResolvedValue(true);
    expect((await app("user").get("/api/announcements").expect(200)).body).toHaveLength(1);
    await app("user").post("/api/announcements/a1/read").send({ userId: "someone-else" }).expect(200);
    expect(store.listAnnouncements).toHaveBeenCalledWith("viewer");
    expect(store.markAnnouncementRead).toHaveBeenCalledWith("a1", "viewer");
  });

  it("returns 404 when marking a missing announcement", async () => {
    store.markAnnouncementRead.mockResolvedValue(false);
    await app("user").post("/api/announcements/none/read").expect(404);
  });

  it.each(["user", "operator"])("forbids %s from writing", async (role) => {
    await app(role).post("/api/announcements").send(input).expect(403);
    await app(role).patch("/api/announcements/a1").send(input).expect(403);
    await app(role).delete("/api/announcements/a1").expect(403);
    expect(store.createAnnouncement).not.toHaveBeenCalled();
    expect(store.updateAnnouncement).not.toHaveBeenCalled();
    expect(store.deleteAnnouncement).not.toHaveBeenCalled();
  });

  it("lets a system admin create, edit and delete with validated input", async () => {
    store.createAnnouncement.mockResolvedValue({ id: "a1" });
    store.updateAnnouncement.mockResolvedValue({ id: "a1" });
    store.deleteAnnouncement.mockResolvedValue(true);
    await app("admin").post("/api/announcements").send(input).expect(201);
    expect(store.createAnnouncement).toHaveBeenCalledWith({ title: "점검 안내", content: "내일 점검합니다." }, "viewer");
    await app("admin").patch("/api/announcements/a1").send(input).expect(200);
    await app("admin").delete("/api/announcements/a1").expect(200);
    await app("admin").post("/api/announcements").send({ title: "  ", content: "x" }).expect(400);
    await app("admin").patch("/api/announcements/a1").send({ title: "x".repeat(201), content: "x" }).expect(400);
  });
});
