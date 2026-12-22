import { Router } from "express";
import { announcementInputSchema } from "@shared/schema";
import { isSystemAdmin } from "../middleware/authMiddleware";
import * as store from "../storage/announcements";
import { asyncHandler, createHttpError } from "./routerHelpers";

function parseInput(body: unknown) {
  const parsed = announcementInputSchema.safeParse(body);
  if (!parsed.success) throw createHttpError(400, "invalid_announcement");
  return parsed.data;
}

export default function createAnnouncementsRouter(isAuthenticated: any) {
  const router = Router();

  router.get("/", isAuthenticated, asyncHandler(async (req: any, res) => {
    res.json(await store.listAnnouncements(req.user.id));
  }));

  router.post("/:id/read", isAuthenticated, asyncHandler(async (req: any, res) => {
    if (!await store.markAnnouncementRead(req.params.id, req.user.id)) throw createHttpError(404, "announcement_not_found");
    res.json({ success: true });
  }));

  router.post("/", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    res.status(201).json(await store.createAnnouncement(parseInput(req.body), req.user.id));
  }));

  router.patch("/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    const updated = await store.updateAnnouncement(req.params.id, parseInput(req.body));
    if (!updated) throw createHttpError(404, "announcement_not_found");
    res.json(updated);
  }));

  router.delete("/:id", isAuthenticated, isSystemAdmin, asyncHandler(async (req: any, res) => {
    if (!await store.deleteAnnouncement(req.params.id)) throw createHttpError(404, "announcement_not_found");
    res.json({ success: true });
  }));

  return router;
}
