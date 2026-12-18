import { accessAudit } from "../middleware/accessAudit";
import { Router } from "express";
import { asyncHandler, createHttpError, verifyPersonaRunOwnership } from "./routerHelpers";
import { applyLedgerCommand, readLedgerProjection, readLedgerSnapshot } from "../services/conversationLedger/service";
import { LedgerError } from "../services/conversationLedger/policy";
import { drainLedgerVoice, finalizeLedgerVoiceCommand } from "../services/conversationLedger/voiceAdapter";
import { db } from "../storage/db";
import { conversationLedgerReports } from "../../shared/schema/conversationLedger";
import { eq, desc } from "drizzle-orm";

/** No enrollment endpoint: live/legacy traffic cannot opt itself into an unfinished rollout. */
export function createConversationLedgerRouter(isAuthenticated: any) {
  const router = Router({ mergeParams: true });
  router.use(accessAudit("ledger"));
  router.get("/reports", isAuthenticated, asyncHandler(async (req: any, res) => {
    await verifyPersonaRunOwnership(req.params.id, req.user.id);
    res.json(await db.select().from(conversationLedgerReports)
      .where(eq(conversationLedgerReports.personaRunId, req.params.id))
      .orderBy(desc(conversationLedgerReports.createdAt)).limit(100));
  }));
  const handle = async (operation: () => Promise<unknown>) => {
    try { return await operation(); }
    catch (error) {
      if (error instanceof LedgerError) throw createHttpError(error.status, error.code);
      throw error;
    }
  };

  router.get("/", isAuthenticated, asyncHandler(async (req: any, res) => {
    await verifyPersonaRunOwnership(req.params.id, req.user.id);
    const raw = req.query.after ?? "0";
    if (typeof raw !== "string" || !/^\d{1,10}$/.test(raw)) throw createHttpError(400, "invalid_ledger_cursor");
    res.json(await handle(() => readLedgerProjection(req.params.id, Number(raw))));
  }));
  router.get("/snapshots/:snapshotId", isAuthenticated, asyncHandler(async (req: any, res) => {
    await verifyPersonaRunOwnership(req.params.id, req.user.id);
    res.json(await handle(() => readLedgerSnapshot(req.params.id, req.params.snapshotId)));
  }));
  router.post("/commands", isAuthenticated, asyncHandler(async (req: any, res) => {
    // Raw ledger reads and commands are owner-only.
    const { personaRun } = await verifyPersonaRunOwnership(req.params.id, req.user.id);
    if (personaRun.mode === "tavus_full") throw createHttpError(409, "tavus_full_pipeline_active");
    if (req.body?.payload?.kind === "session.close" && personaRun.duplexRuntime?.config.evaluationSnapshot) {
      const ack = await handle(() => finalizeLedgerVoiceCommand(req.params.id, req.body));
      res.json({ type: 'ledger.ack', ack });
      return;
    }
    if (req.body?.payload?.kind === "session.close") await drainLedgerVoice(req.params.id);
    const ack = await handle(() => applyLedgerCommand(req.params.id, req.body, "client"));
    res.json({ type: "ledger.ack", ack }); // applyLedgerCommand has already committed.
  }));
  return router;
}
