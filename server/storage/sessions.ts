import { type ScenarioRun, type InsertScenarioRun, type PersonaRun, type InsertPersonaRun, type ChatMessage, type InsertChatMessage, type SimulationEvent, type InsertSimulationEvent, scenarioRuns, personaRuns, chatMessages, simulationEvents, userPersonas } from "@shared/schema";
import { db } from "./db";
import { eq, asc, desc, inArray, and, isNotNull, ne, sql, gte, like, notLike } from "drizzle-orm";
import { hasLedgerProtocol, ledgerChatMessages } from "../services/conversationLedger/transcript";
import { LedgerError } from "../services/conversationLedger/policy";
import { users } from "@shared/schema";
import { ledgerRuntimeBinding } from "../services/conversationLedger/transcript";
import { resolveConversationLanguage } from "../../shared/conversationLanguage";
import { isNull, or } from "drizzle-orm";
import { PERSONA_X_LIKE_PATTERNS, PERSONA_X_FREE_CHAT_ID } from "@shared/personaX";

/** personaType 필터: 'mbti'는 롤플레이(PersonaX 3종 제외), 'user'는 PersonaX 전체. */
export function personaTypeCondition(personaType: 'mbti' | 'user' | 'all') {
  if (personaType === 'all') return undefined;
  // PersonaX 접두사는 scenario_runs.scenario_id에 저장된다. 구형 행은 persona_runs.persona_id에도 있을 수 있다.
  const personaX = or(
    eq(scenarioRuns.scenarioId, PERSONA_X_FREE_CHAT_ID),
    ...PERSONA_X_LIKE_PATTERNS.flatMap(p => [like(scenarioRuns.scenarioId, p), like(personaRuns.personaId, p)]),
  )!;
  return personaType === 'user' ? personaX : sql`NOT (${personaX})`;
}

async function ownerLanguage(scenarioRunId: string) {
  const [owner] = await db.select({ language: users.preferredLanguage }).from(scenarioRuns)
    .innerJoin(users, eq(users.id, scenarioRuns.userId)).where(eq(scenarioRuns.id, scenarioRunId));
  return owner?.language;
}

/** Compare-and-set keeps concurrent first accesses from changing a legacy run. */
async function pinLanguage(run: PersonaRun | undefined): Promise<PersonaRun | undefined> {
  if (!run || run.language != null) return run;
  const bound = run.transcriptProtocol === "ledger-v1" ? await ledgerRuntimeBinding(run.id) : null;
  const language = resolveConversationLanguage(bound?.language, undefined, await ownerLanguage(run.scenarioRunId));
  const [pinned] = await db.update(personaRuns).set({ language })
    .where(and(eq(personaRuns.id, run.id), isNull(personaRuns.language))).returning();
  if (pinned) return pinned;
  const [winner] = await db.select().from(personaRuns).where(eq(personaRuns.id, run.id));
  return winner;
}

export type ScenarioRunWithPersonaRuns = ScenarioRun & { personaRuns: PersonaRun[] };
export type EmotionStat = { emotion: string; count: number };
export type EmotionStatByScenario = { scenarioId: string; scenarioName: string; emotions: EmotionStat[]; totalCount: number };
export type EmotionStatByMbti = { mbti: string; emotions: EmotionStat[]; totalCount: number };
export type EmotionStatByDifficulty = { difficulty: number; emotions: EmotionStat[]; totalCount: number };
export type EmotionStatByPersona = { personaId: string; personaName: string; mbtiType: string | null; emotions: EmotionStat[]; totalCount: number };
export type EmotionTimeline = { turnIndex: number; emotion: string | null; message: string };

export interface ISessionsStorage {
  createScenarioRun(scenarioRun: InsertScenarioRun): Promise<ScenarioRun>;
  getScenarioRun(id: string): Promise<ScenarioRun | undefined>;
  updateScenarioRun(id: string, updates: Partial<ScenarioRun>): Promise<ScenarioRun>;
  getUserScenarioRuns(userId: string): Promise<ScenarioRun[]>;
  getAllScenarioRuns(): Promise<ScenarioRun[]>;
  findActiveScenarioRun(userId: string, scenarioId: string): Promise<ScenarioRun | undefined>;
  abandonActiveScenarioRuns(userId: string, scenarioId: string): Promise<void>;
  getUserScenarioRunsWithPersonaRuns(userId: string): Promise<ScenarioRunWithPersonaRuns[]>;
  getScenarioRunWithPersonaRuns(id: string): Promise<ScenarioRunWithPersonaRuns | undefined>;

  createPersonaRun(personaRun: InsertPersonaRun, activePersonaIndex?: number): Promise<PersonaRun>;
  getPersonaRun(id: string): Promise<PersonaRun | undefined>;
  getPersonaRunByConversationId(conversationId: string): Promise<PersonaRun | undefined>;
  updatePersonaRun(id: string, updates: Partial<PersonaRun>): Promise<PersonaRun>;
  getPersonaRunsByScenarioRun(scenarioRunId: string): Promise<PersonaRun[]>;
  getAllPersonaRuns(): Promise<PersonaRun[]>;

  createChatMessage(message: InsertChatMessage): Promise<ChatMessage>;
  upsertVoiceTranscript(
    message: InsertChatMessage & { voiceTurnId: string; voiceTranscriptFinal: boolean },
  ): Promise<ChatMessage>;
  getChatMessagesByPersonaRun(personaRunId: string): Promise<ChatMessage[]>;
  deleteChatMessagesByPersonaRun(personaRunId: string): Promise<void>;
  getAllEmotionStats(scenarioIds?: string[], personaType?: 'mbti' | 'user' | 'all'): Promise<EmotionStat[]>;
  getEmotionStatsByScenario(scenarioIds?: string[], personaType?: 'mbti' | 'user' | 'all'): Promise<EmotionStatByScenario[]>;
  getEmotionStatsByMbti(scenarioIds?: string[]): Promise<EmotionStatByMbti[]>;
  getEmotionStatsByDifficulty(scenarioIds?: string[], personaType?: 'mbti' | 'user' | 'all'): Promise<EmotionStatByDifficulty[]>;
  getEmotionStatsByPersona(scenarioIds?: string[], personaType?: 'mbti' | 'user' | 'all', since?: Date): Promise<EmotionStatByPersona[]>;
  getEmotionTimelineByPersonaRun(personaRunId: string): Promise<EmotionTimeline[]>;

  deleteScenarioRun(id: string): Promise<void>;

  createSimulationEvent(event: InsertSimulationEvent): Promise<SimulationEvent>;
  getSimulationEventsByPersonaRun(personaRunId: string): Promise<SimulationEvent[]>;
  hasSimulationData(personaRunId: string): Promise<boolean>;
  getSimulationState(personaRunId: string): Promise<Record<string, unknown> | null>;
  saveSimulationState(personaRunId: string, state: Record<string, unknown>): Promise<void>;
}

type Constructor<T = {}> = new (...args: any[]) => T;

export function SessionsMixin<TBase extends Constructor>(Base: TBase) {
  return class extends Base implements ISessionsStorage {
    async createScenarioRun(insertScenarioRun: InsertScenarioRun): Promise<ScenarioRun> {
      const [scenarioRun] = await db.insert(scenarioRuns).values({ ...insertScenarioRun, gatewayOrgId: insertScenarioRun.userId ? sql`(select ${users.organizationId} from ${users} where ${users.id} = ${insertScenarioRun.userId})` : null } as any).returning();
      return scenarioRun;
    }

    async getScenarioRun(id: string): Promise<ScenarioRun | undefined> {
      const [scenarioRun] = await db.select().from(scenarioRuns).where(eq(scenarioRuns.id, id));
      return scenarioRun;
    }

    async updateScenarioRun(id: string, updates: Partial<ScenarioRun>): Promise<ScenarioRun> {
      const [scenarioRun] = await db.update(scenarioRuns).set({ ...updates, gatewayOrgId: undefined }).where(eq(scenarioRuns.id, id)).returning();
      if (!scenarioRun) throw new Error("ScenarioRun not found");
      return scenarioRun;
    }

    async getUserScenarioRuns(userId: string): Promise<ScenarioRun[]> {
      return await db.select().from(scenarioRuns).where(and(eq(scenarioRuns.userId, userId), ne(scenarioRuns.status, 'abandoned'))).orderBy(desc(scenarioRuns.startedAt));
    }

    async getAllScenarioRuns(): Promise<ScenarioRun[]> {
      return await db.select().from(scenarioRuns).orderBy(desc(scenarioRuns.startedAt));
    }

    async findActiveScenarioRun(userId: string, scenarioId: string): Promise<ScenarioRun | undefined> {
      const [activeRun] = await db
        .select()
        .from(scenarioRuns)
        .where(and(eq(scenarioRuns.userId, userId), eq(scenarioRuns.scenarioId, scenarioId), eq(scenarioRuns.status, 'active')))
        .orderBy(desc(scenarioRuns.startedAt))
        .limit(1);
      return activeRun;
    }

    async abandonActiveScenarioRuns(userId: string, scenarioId: string): Promise<void> {
      await db
        .update(scenarioRuns)
        .set({ status: 'abandoned' })
        .where(and(eq(scenarioRuns.userId, userId), eq(scenarioRuns.scenarioId, scenarioId), eq(scenarioRuns.status, 'active')));
    }

    async getUserScenarioRunsWithPersonaRuns(userId: string): Promise<(ScenarioRun & { personaRuns: PersonaRun[] })[]> {
      const userScenarioRuns = await db.select().from(scenarioRuns).where(and(eq(scenarioRuns.userId, userId), ne(scenarioRuns.status, 'abandoned'))).orderBy(desc(scenarioRuns.startedAt));
      if (userScenarioRuns.length === 0) return [];
      const scenarioRunIds = userScenarioRuns.map(sr => sr.id);
      const allPersonaRuns = await db.select().from(personaRuns).where(inArray(personaRuns.scenarioRunId, scenarioRunIds)).orderBy(asc(personaRuns.phase));
      const personaRunsByScenarioId = new Map<string, PersonaRun[]>();
      for (const pr of allPersonaRuns) {
        const list = personaRunsByScenarioId.get(pr.scenarioRunId) ?? [];
        list.push(pr);
        personaRunsByScenarioId.set(pr.scenarioRunId, list);
      }
      return userScenarioRuns.map(sr => ({ ...sr, personaRuns: personaRunsByScenarioId.get(sr.id) ?? [] }));
    }

    async getScenarioRunWithPersonaRuns(id: string): Promise<(ScenarioRun & { personaRuns: PersonaRun[] }) | undefined> {
      const scenarioRun = await this.getScenarioRun(id);
      if (!scenarioRun) return undefined;
      const personas = await this.getPersonaRunsByScenarioRun(id);
      return { ...scenarioRun, personaRuns: personas };
    }

    async createPersonaRun(insertPersonaRun: InsertPersonaRun, activePersonaIndex = 0): Promise<PersonaRun> {
      const language = resolveConversationLanguage(undefined, insertPersonaRun.language,
        insertPersonaRun.language == null ? await ownerLanguage(insertPersonaRun.scenarioRunId) : undefined);
      const [personaRun] = await db.insert(personaRuns).values({ ...insertPersonaRun, language, activePersonaIndex }).returning();
      return personaRun;
    }

    async getPersonaRun(id: string): Promise<PersonaRun | undefined> {
      const [personaRun] = await db.select().from(personaRuns).where(eq(personaRuns.id, id));
      return pinLanguage(personaRun);
    }

    async getPersonaRunByConversationId(conversationId: string): Promise<PersonaRun | undefined> {
      const [personaRun] = await db.select().from(personaRuns).where(eq(personaRuns.conversationId, conversationId));
      return pinLanguage(personaRun);
    }

    async updatePersonaRun(id: string, updates: Partial<PersonaRun>): Promise<PersonaRun> {
      const [personaRun] = await db.update(personaRuns).set(updates).where(eq(personaRuns.id, id)).returning();
      if (!personaRun) throw new Error("PersonaRun not found");
      return personaRun;
    }

    async getPersonaRunsByScenarioRun(scenarioRunId: string): Promise<PersonaRun[]> {
      return await db.select().from(personaRuns).where(eq(personaRuns.scenarioRunId, scenarioRunId)).orderBy(asc(personaRuns.phase));
    }

    async getAllPersonaRuns(): Promise<PersonaRun[]> {
      return await db.select().from(personaRuns).orderBy(desc(personaRuns.startedAt));
    }

    async createChatMessage(insertMessage: InsertChatMessage): Promise<ChatMessage> {
      if (await hasLedgerProtocol(insertMessage.personaRunId)) throw new LedgerError("ledger_writer_required");
      const [message] = await db.insert(chatMessages).values(insertMessage).returning();
      return message;
    }

    async upsertVoiceTranscript(
      insertMessage: InsertChatMessage & { voiceTurnId: string; voiceTranscriptFinal: boolean },
    ): Promise<ChatMessage> {
      if (await hasLedgerProtocol(insertMessage.personaRunId)) throw new LedgerError("ledger_writer_required");
      return db.transaction(async tx => {
        // Serialize all voice-transcript identity decisions for one conversation.
        // This covers page-hide beacons racing the server's orphan-close flush.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${insertMessage.personaRunId}))`,
        );

        const [byVoiceTurn] = await tx
          .select()
          .from(chatMessages)
          .where(and(
            eq(chatMessages.personaRunId, insertMessage.personaRunId),
            eq(chatMessages.voiceTurnId, insertMessage.voiceTurnId),
          ))
          .limit(1);

        if (byVoiceTurn) {
          if (byVoiceTurn.voiceTranscriptFinal) return byVoiceTurn;
          const [updated] = await tx
            .update(chatMessages)
            .set({
              message: insertMessage.message,
              voiceTranscriptFinal: insertMessage.voiceTranscriptFinal,
              createdAt: insertMessage.createdAt,
            })
            .where(eq(chatMessages.id, byVoiceTurn.id))
            .returning();
          return updated;
        }

        const [atPosition] = await tx
          .select()
          .from(chatMessages)
          .where(and(
            eq(chatMessages.personaRunId, insertMessage.personaRunId),
            eq(chatMessages.turnIndex, insertMessage.turnIndex),
            eq(chatMessages.sender, 'user'),
          ))
          .limit(1);

        if (atPosition && !atPosition.voiceTurnId) {
          const [updated] = await tx
            .update(chatMessages)
            .set({
              ...insertMessage,
              turnIndex: atPosition.turnIndex,
            })
            .where(eq(chatMessages.id, atPosition.id))
            .returning();
          return updated;
        }

        let turnIndex = insertMessage.turnIndex;
        if (atPosition) {
          const [last] = await tx
            .select({ turnIndex: chatMessages.turnIndex })
            .from(chatMessages)
            .where(eq(chatMessages.personaRunId, insertMessage.personaRunId))
            .orderBy(desc(chatMessages.turnIndex))
            .limit(1);
          turnIndex = Math.max(turnIndex, (last?.turnIndex ?? -1) + 1);
        }

        const [created] = await tx
          .insert(chatMessages)
          .values({ ...insertMessage, turnIndex })
          .returning();
        return created;
      });
    }

    async getChatMessagesByPersonaRun(personaRunId: string): Promise<ChatMessage[]> {
      if (await hasLedgerProtocol(personaRunId)) return ledgerChatMessages(personaRunId);
      return await db.select().from(chatMessages).where(eq(chatMessages.personaRunId, personaRunId)).orderBy(sql`turn_index ASC NULLS LAST`, asc(chatMessages.createdAt));
    }

    async deleteChatMessagesByPersonaRun(personaRunId: string): Promise<void> {
      if (await hasLedgerProtocol(personaRunId)) throw new LedgerError("ledger_history_immutable");
      await db.delete(chatMessages).where(eq(chatMessages.personaRunId, personaRunId));
    }

    async getAllEmotionStats(scenarioIds?: string[], personaType: 'mbti' | 'user' | 'all' = 'mbti'): Promise<{ emotion: string; count: number }[]> {
      const baseConditions: any[] = [eq(chatMessages.sender, 'ai'), isNotNull(chatMessages.emotion), ne(scenarioRuns.status, 'abandoned')];
      { const typeCond = personaTypeCondition(personaType); if (typeCond) baseConditions.push(typeCond); }
      if (scenarioIds && scenarioIds.length > 0) baseConditions.push(inArray(scenarioRuns.scenarioId, scenarioIds));
      const result = await db.select({ emotion: chatMessages.emotion, count: sql<number>`count(*)::int` })
        .from(chatMessages)
        .innerJoin(personaRuns, eq(chatMessages.personaRunId, personaRuns.id))
        .innerJoin(scenarioRuns, eq(personaRuns.scenarioRunId, scenarioRuns.id))
        .where(and(...baseConditions))
        .groupBy(chatMessages.emotion)
        .orderBy(desc(sql`count(*)`));
      return result.filter(r => r.emotion !== null) as { emotion: string; count: number }[];
    }

    async getEmotionStatsByScenario(scenarioIds?: string[], personaType: 'mbti' | 'user' | 'all' = 'mbti'): Promise<{ scenarioId: string; scenarioName: string; emotions: { emotion: string; count: number }[]; totalCount: number }[]> {
      const whereConditions: any[] = [eq(chatMessages.sender, 'ai'), isNotNull(chatMessages.emotion), ne(scenarioRuns.status, 'abandoned')];
      { const typeCond = personaTypeCondition(personaType); if (typeCond) whereConditions.push(typeCond); }
      if (scenarioIds && scenarioIds.length > 0) whereConditions.push(inArray(scenarioRuns.scenarioId, scenarioIds));
      const result = await db.select({
        scenarioId: scenarioRuns.scenarioId,
        scenarioName: scenarioRuns.scenarioName,
        emotion: chatMessages.emotion,
        count: sql<number>`count(*)::int`,
      })
        .from(chatMessages)
        .innerJoin(personaRuns, eq(chatMessages.personaRunId, personaRuns.id))
        .innerJoin(scenarioRuns, eq(personaRuns.scenarioRunId, scenarioRuns.id))
        .where(and(...whereConditions))
        .groupBy(scenarioRuns.scenarioId, scenarioRuns.scenarioName, chatMessages.emotion)
        .orderBy(scenarioRuns.scenarioId, desc(sql`count(*)`));
      const scenarioMap = new Map<string, { scenarioId: string; scenarioName: string; emotions: { emotion: string; count: number }[]; totalCount: number }>();
      for (const row of result) {
        if (!row.emotion) continue;
        if (!scenarioMap.has(row.scenarioId)) {
          scenarioMap.set(row.scenarioId, { scenarioId: row.scenarioId, scenarioName: row.scenarioName, emotions: [], totalCount: 0 });
        }
        const scenario = scenarioMap.get(row.scenarioId)!;
        scenario.emotions.push({ emotion: row.emotion, count: row.count });
        scenario.totalCount += row.count;
      }
      return Array.from(scenarioMap.values()).sort((a, b) => b.totalCount - a.totalCount);
    }

    async getEmotionStatsByMbti(scenarioIds?: string[]): Promise<{ mbti: string; emotions: { emotion: string; count: number }[]; totalCount: number }[]> {
      const whereConditions: any[] = [eq(chatMessages.sender, 'ai'), isNotNull(chatMessages.emotion), isNotNull(personaRuns.mbtiType), ne(scenarioRuns.status, 'abandoned'), personaTypeCondition('mbti')!];
      if (scenarioIds && scenarioIds.length > 0) whereConditions.push(inArray(scenarioRuns.scenarioId, scenarioIds));
      const result = await db.select({ mbti: personaRuns.mbtiType, emotion: chatMessages.emotion, count: sql<number>`count(*)::int` })
        .from(chatMessages)
        .innerJoin(personaRuns, eq(chatMessages.personaRunId, personaRuns.id))
        .innerJoin(scenarioRuns, eq(personaRuns.scenarioRunId, scenarioRuns.id))
        .where(and(...whereConditions))
        .groupBy(personaRuns.mbtiType, chatMessages.emotion)
        .orderBy(personaRuns.mbtiType, desc(sql`count(*)`));
      const mbtiMap = new Map<string, { mbti: string; emotions: { emotion: string; count: number }[]; totalCount: number }>();
      for (const row of result) {
        if (!row.emotion || !row.mbti) continue;
        if (!mbtiMap.has(row.mbti)) mbtiMap.set(row.mbti, { mbti: row.mbti, emotions: [], totalCount: 0 });
        const mbtiData = mbtiMap.get(row.mbti)!;
        mbtiData.emotions.push({ emotion: row.emotion, count: row.count });
        mbtiData.totalCount += row.count;
      }
      return Array.from(mbtiMap.values()).sort((a, b) => b.totalCount - a.totalCount);
    }

    async getEmotionStatsByDifficulty(scenarioIds?: string[], personaType: 'mbti' | 'user' | 'all' = 'mbti'): Promise<{ difficulty: number; emotions: { emotion: string; count: number }[]; totalCount: number }[]> {
      const whereConditions: any[] = [eq(chatMessages.sender, 'ai'), isNotNull(chatMessages.emotion), isNotNull(personaRuns.difficulty), ne(scenarioRuns.status, 'abandoned')];
      { const typeCond = personaTypeCondition(personaType); if (typeCond) whereConditions.push(typeCond); }
      if (scenarioIds && scenarioIds.length > 0) whereConditions.push(inArray(scenarioRuns.scenarioId, scenarioIds));
      const result = await db.select({ difficulty: personaRuns.difficulty, emotion: chatMessages.emotion, count: sql<number>`count(*)::int` })
        .from(chatMessages)
        .innerJoin(personaRuns, eq(chatMessages.personaRunId, personaRuns.id))
        .innerJoin(scenarioRuns, eq(personaRuns.scenarioRunId, scenarioRuns.id))
        .where(and(...whereConditions))
        .groupBy(personaRuns.difficulty, chatMessages.emotion)
        .orderBy(personaRuns.difficulty, desc(sql`count(*)`));
      const difficultyMap = new Map<number, { difficulty: number; emotions: { emotion: string; count: number }[]; totalCount: number }>();
      for (const row of result) {
        if (!row.emotion || row.difficulty === null) continue;
        if (!difficultyMap.has(row.difficulty)) difficultyMap.set(row.difficulty, { difficulty: row.difficulty, emotions: [], totalCount: 0 });
        const difficultyData = difficultyMap.get(row.difficulty)!;
        difficultyData.emotions.push({ emotion: row.emotion, count: row.count });
        difficultyData.totalCount += row.count;
      }
      return Array.from(difficultyMap.values()).sort((a, b) => a.difficulty - b.difficulty);
    }

    async getEmotionStatsByPersona(scenarioIds?: string[], personaType: 'mbti' | 'user' | 'all' = 'mbti', since?: Date): Promise<EmotionStatByPersona[]> {
      // Length of the sentinel prefix "__user_persona__:" is 17 characters; SUBSTRING FROM 18 yields the UUID.
      const SENTINEL_OFFSET = 18;
      const whereConditions: any[] = [
        eq(chatMessages.sender, 'ai'),
        isNotNull(chatMessages.emotion),
        // Require that at least one of user_personas.name (for PersonaX rows joined via LEFT JOIN)
        // or persona_runs.persona_name is non-null — this allows persona_runs with a NULL
        // personaName to still resolve a display name from user_personas.
        sql`COALESCE(${userPersonas.name}, ${personaRuns.personaName}) IS NOT NULL`,
        ne(scenarioRuns.status, 'abandoned'),
      ];
      { const typeCond = personaTypeCondition(personaType); if (typeCond) whereConditions.push(typeCond); }
      if (scenarioIds && scenarioIds.length > 0) whereConditions.push(inArray(scenarioRuns.scenarioId, scenarioIds));
      if (since) whereConditions.push(gte(chatMessages.createdAt, since));
      const result = await db.select({
        personaId: personaRuns.personaId,
        personaName: sql<string>`COALESCE(${userPersonas.name}, ${personaRuns.personaName})`,
        mbtiType: personaRuns.mbtiType,
        emotion: chatMessages.emotion,
        count: sql<number>`count(*)::int`,
      })
        .from(chatMessages)
        .innerJoin(personaRuns, eq(chatMessages.personaRunId, personaRuns.id))
        .innerJoin(scenarioRuns, eq(personaRuns.scenarioRunId, scenarioRuns.id))
        .leftJoin(userPersonas, sql`${personaRuns.personaId} LIKE '__user_persona__%' AND ${userPersonas.id} = SUBSTRING(${personaRuns.personaId} FROM ${SENTINEL_OFFSET})`)
        .where(and(...whereConditions))
        .groupBy(personaRuns.personaId, personaRuns.personaName, personaRuns.mbtiType, chatMessages.emotion, userPersonas.name)
        .orderBy(personaRuns.personaId, desc(sql`count(*)`));
      const personaMap = new Map<string, EmotionStatByPersona>();
      for (const row of result) {
        if (!row.emotion || !row.personaName) continue;
        if (!personaMap.has(row.personaId)) {
          personaMap.set(row.personaId, { personaId: row.personaId, personaName: row.personaName, mbtiType: row.mbtiType, emotions: [], totalCount: 0 });
        }
        const personaData = personaMap.get(row.personaId)!;
        personaData.emotions.push({ emotion: row.emotion, count: row.count });
        personaData.totalCount += row.count;
      }
      return Array.from(personaMap.values()).sort((a, b) => b.totalCount - a.totalCount);
    }

    async getEmotionTimelineByPersonaRun(personaRunId: string): Promise<EmotionTimeline[]> {
      return await db.select({ turnIndex: chatMessages.turnIndex, emotion: chatMessages.emotion, message: chatMessages.message })
        .from(chatMessages)
        .where(and(eq(chatMessages.personaRunId, personaRunId), eq(chatMessages.sender, 'ai')))
        .orderBy(asc(chatMessages.turnIndex));
    }

    async deleteScenarioRun(id: string): Promise<void> {
      await db.delete(scenarioRuns).where(eq(scenarioRuns.id, id));
    }

    async createSimulationEvent(event: InsertSimulationEvent): Promise<SimulationEvent> {
      const [created] = await db.insert(simulationEvents).values(event as any).returning();
      return created;
    }

    async getSimulationEventsByPersonaRun(personaRunId: string): Promise<SimulationEvent[]> {
      return await db.select().from(simulationEvents)
        .where(eq(simulationEvents.personaRunId, personaRunId))
        .orderBy(asc(simulationEvents.createdAt));
    }

    async hasSimulationData(personaRunId: string): Promise<boolean> {
      const [row] = await db.select({ count: sql<number>`count(*)::int` })
        .from(simulationEvents)
        .where(and(
          eq(simulationEvents.personaRunId, personaRunId),
          eq(simulationEvents.eventType, 'auto_evaluation'),
          eq(simulationEvents.includeInReport, true),
        ));
      return (row?.count ?? 0) > 0;
    }

    async getSimulationState(personaRunId: string): Promise<Record<string, unknown> | null> {
      const [row] = await db.select({ simulationState: personaRuns.simulationState })
        .from(personaRuns)
        .where(eq(personaRuns.id, personaRunId));
      if (!row) return null;
      return (row.simulationState as Record<string, unknown>) ?? null;
    }

    async saveSimulationState(personaRunId: string, state: Record<string, unknown>): Promise<void> {
      await db.update(personaRuns).set({ simulationState: state as any }).where(eq(personaRuns.id, personaRunId));
    }
  };
}

export class MemSessionsStorage implements ISessionsStorage {
  async createScenarioRun(_: InsertScenarioRun): Promise<ScenarioRun> { throw new Error("MemStorage does not support Scenario Runs"); }
  async getScenarioRun(_: string): Promise<ScenarioRun | undefined> { throw new Error("MemStorage does not support Scenario Runs"); }
  async updateScenarioRun(_: string, __: Partial<ScenarioRun>): Promise<ScenarioRun> { throw new Error("MemStorage does not support Scenario Runs"); }
  async getUserScenarioRuns(_: string): Promise<ScenarioRun[]> { throw new Error("MemStorage does not support Scenario Runs"); }
  async getAllScenarioRuns(): Promise<ScenarioRun[]> { throw new Error("MemStorage does not support Scenario Runs"); }
  async findActiveScenarioRun(_: string, __: string): Promise<ScenarioRun | undefined> { throw new Error("MemStorage does not support Scenario Runs"); }
  async abandonActiveScenarioRuns(_: string, __: string): Promise<void> { }
  async getUserScenarioRunsWithPersonaRuns(_: string): Promise<ScenarioRunWithPersonaRuns[]> { throw new Error("MemStorage does not support Scenario Runs"); }
  async getScenarioRunWithPersonaRuns(_: string): Promise<ScenarioRunWithPersonaRuns | undefined> { throw new Error("MemStorage does not support Scenario Runs"); }
  async createPersonaRun(_: InsertPersonaRun): Promise<PersonaRun> { throw new Error("MemStorage does not support Persona Runs"); }
  async getPersonaRun(_: string): Promise<PersonaRun | undefined> { throw new Error("MemStorage does not support Persona Runs"); }
  async getPersonaRunByConversationId(_: string): Promise<PersonaRun | undefined> { throw new Error("MemStorage does not support Persona Runs"); }
  async updatePersonaRun(_: string, __: Partial<PersonaRun>): Promise<PersonaRun> { throw new Error("MemStorage does not support Persona Runs"); }
  async getPersonaRunsByScenarioRun(_: string): Promise<PersonaRun[]> { throw new Error("MemStorage does not support Persona Runs"); }
  async getAllPersonaRuns(): Promise<PersonaRun[]> { throw new Error("MemStorage does not support Persona Runs"); }
  async createChatMessage(_: InsertChatMessage): Promise<ChatMessage> { throw new Error("MemStorage does not support Chat Messages"); }
  async upsertVoiceTranscript(_: InsertChatMessage & { voiceTurnId: string; voiceTranscriptFinal: boolean }): Promise<ChatMessage> { throw new Error("MemStorage does not support Chat Messages"); }
  async getChatMessagesByPersonaRun(_: string): Promise<ChatMessage[]> { throw new Error("MemStorage does not support Chat Messages"); }
  async deleteChatMessagesByPersonaRun(_: string): Promise<void> { throw new Error("MemStorage does not support Chat Messages"); }
  async getAllEmotionStats(_?: string[], __?: 'mbti' | 'user' | 'all'): Promise<EmotionStat[]> { throw new Error("MemStorage does not support emotion stats"); }
  async getEmotionStatsByScenario(_?: string[], __?: 'mbti' | 'user' | 'all'): Promise<EmotionStatByScenario[]> { throw new Error("MemStorage does not support emotion stats by scenario"); }
  async getEmotionStatsByMbti(_?: string[]): Promise<EmotionStatByMbti[]> { throw new Error("MemStorage does not support emotion stats by MBTI"); }
  async getEmotionStatsByDifficulty(_?: string[], __?: 'mbti' | 'user' | 'all'): Promise<EmotionStatByDifficulty[]> { throw new Error("MemStorage does not support emotion stats by difficulty"); }
  async getEmotionStatsByPersona(_?: string[], __?: 'mbti' | 'user' | 'all'): Promise<EmotionStatByPersona[]> { throw new Error("MemStorage does not support emotion stats by persona"); }
  async getEmotionTimelineByPersonaRun(_: string): Promise<EmotionTimeline[]> { throw new Error("MemStorage does not support emotion timeline"); }
  async deleteScenarioRun(_: string): Promise<void> { throw new Error("MemStorage does not support deleteScenarioRun"); }
  async createSimulationEvent(_: InsertSimulationEvent): Promise<SimulationEvent> { throw new Error("MemStorage does not support simulation events"); }
  async getSimulationEventsByPersonaRun(_: string): Promise<SimulationEvent[]> { return []; }
  async hasSimulationData(_: string): Promise<boolean> { return false; }
  async getSimulationState(_: string): Promise<Record<string, unknown> | null> { return null; }
  async saveSimulationState(_: string, __: Record<string, unknown>): Promise<void> { }
}
