import { Router, Request, Response, NextFunction } from "express";
import { ObjectStorageService } from "../replit_integrations/object_storage/objectStorage";
import { asyncHandler, createHttpError } from "./routerHelpers";

const router = Router();

const ALLOWED_PREFIXES = ["scenarios/", "videos/", "personas/", "uploads/"];

const isAuthenticated = async (req: Request, res: Response, next: NextFunction) => {
  const { isAuthenticated: authCheck } = await import("../auth");
  return authCheck(req, res, next);
};

router.get("/signed-url", isAuthenticated, asyncHandler(async (req, res) => {
  const objectPath = String(req.query.path || "");

  if (!objectPath) {
    throw createHttpError(400, "Missing path parameter");
  }

  if (objectPath.includes("..")) {
    throw createHttpError(400, "Invalid path");
  }

  const isAllowed = ALLOWED_PREFIXES.some(prefix => objectPath.startsWith(prefix));
  if (!isAllowed) {
    throw createHttpError(403, "Forbidden path");
  }

  res.json({
    url: `/objects?key=${encodeURIComponent(objectPath)}`,
    expiresIn: 3600,
  });
}));

router.get("/exists", isAuthenticated, asyncHandler(async (req, res) => {
  const objectPath = String(req.query.path || "");

  if (!objectPath || objectPath.includes("..")) {
    throw createHttpError(400, "Invalid path");
  }

  const isAllowed = ALLOWED_PREFIXES.some(prefix => objectPath.startsWith(prefix));
  if (!isAllowed) {
    throw createHttpError(403, "Forbidden path");
  }

  const svc = new ObjectStorageService();
  const exists = await svc.publicObjectExists(objectPath).catch(() => false);
  res.json({ exists });
}));

export default router;
