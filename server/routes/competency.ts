import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { competencyVersions as versions } from "@shared/schema";
import { approvalError, draftSchema, issues } from "../../shared/competency";
import { accessAudit } from "../middleware/accessAudit";
import { storage, db } from "../storage";
import { hrOrg } from "../services/enterprise/policy";
import { choices, studioEnabled } from "../services/enterprise/competency";
import { asyncHandler, createHttpError } from "./routerHelpers";

const router = Router();
router.use(accessAudit("competency"));
router.use(
  asyncHandler(async (req, res, next) => {
    if (!studioEnabled()) return res.sendStatus(404);
    const actor = await storage.getUser(req.user.id);
    const org = hrOrg(actor, undefined);
    if (
      !org ||
      !actor ||
      actor.role !== req.user.role ||
      !(await storage.getOrganization(org))?.isActive
    )
      return res.sendStatus(403);
    res.locals.reviewOrg = org;
    res.locals.canPublish = actor.role === "admin";
    next();
  }),
);
router.get("/status", (_req, res) => res.json({ enabled: true }));
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const org = res.locals.reviewOrg;
    const rows = await db
      .select()
      .from(versions)
      .where(eq(versions.org, org))
      .orderBy(desc(versions.version));
    res.json({
      choices: await choices(org),
      canPublish: res.locals.canPublish,
      revisions: rows.map(
        ({ id, version, base, title, rows, author, publishedAt }) => ({
          id,
          version,
          base,
          title,
          rows,
          mine: author === req.user.id,
          publishedAt,
        }),
      ),
    });
  }),
);

router.post(
  "/drafts",
  asyncHandler(async (req, res) => {
    const org = res.locals.reviewOrg;
    const parsed = draftSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "필수 항목과 숫자 범위를 확인하세요." });
    const data = parsed.data;
    const id = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('competency'),hashtext(${org}))`,
      );
      const invalid = issues(data.rows, await choices(org, tx));
      if (invalid.length) throw createHttpError(400, invalid[0]);
      const [last] = await tx
        .select({ version: versions.version })
        .from(versions)
        .where(eq(versions.org, org))
        .orderBy(desc(versions.version))
        .limit(1);
      const [live] = await tx
        .select({ version: versions.version })
        .from(versions)
        .where(and(eq(versions.org, org), isNotNull(versions.publishedAt)))
        .orderBy(desc(versions.version))
        .limit(1);
      if ((live?.version ?? 0) !== data.base)
        throw createHttpError(409, "최신 버전을 다시 불러오세요.");
      const id = randomUUID();
      await tx.insert(versions).values({
        ...data,
        id,
        org,
        version: (last?.version ?? 0) + 1,
        author: req.user.id,
      });
      return id;
    });
    res.status(201).json({ id });
  }),
);
router.post(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    if (!res.locals.canPublish) return res.sendStatus(403);
    const org = res.locals.reviewOrg;
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('competency'),hashtext(${org}))`,
      );
      const [draft] = await tx
        .select()
        .from(versions)
        .where(and(eq(versions.org, org), eq(versions.id, req.params.id)));
      if (!draft) throw createHttpError(404, "초안을 찾을 수 없습니다.");
      const [live] = await tx
        .select({ version: versions.version })
        .from(versions)
        .where(and(eq(versions.org, org), isNotNull(versions.publishedAt)))
        .orderBy(desc(versions.version))
        .limit(1);
      const reason = approvalError(draft, req.user.id, live?.version ?? 0);
      if (reason) throw createHttpError(409, reason);
      const invalid = issues(draft.rows, await choices(org, tx));
      if (invalid.length) throw createHttpError(409, invalid[0]);
      await tx
        .update(versions)
        .set({ approvedBy: req.user.id, publishedAt: new Date() })
        .where(
          and(
            eq(versions.org, org),
            eq(versions.id, draft.id),
            isNull(versions.publishedAt),
          ),
        );
    });
    res.json({ published: true });
  }),
);
export default router;
