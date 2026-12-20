import { describe, it, expect } from 'vitest';
import { isPersonaXScenarioId, PERSONA_X_LIKE_PATTERNS } from '../../shared/personaX';
import { MemConversationsStorage } from '../../server/storage/conversations';
import { readFileSync } from 'fs';

describe('isPersonaXScenarioId', () => {
  it('recognises all three PersonaX prefixes', () => {
    expect(isPersonaXScenarioId('__free_chat__')).toBe(true);
    expect(isPersonaXScenarioId('__user_persona__:abc')).toBe(true);
    expect(isPersonaXScenarioId('__mbti_persona__:INTJ')).toBe(true);
  });
  it('does not match roleplay or empty ids', () => {
    expect(isPersonaXScenarioId('scenario-1')).toBe(false);
    expect(isPersonaXScenarioId('__other__')).toBe(false);
    expect(isPersonaXScenarioId(null)).toBe(false);
    expect(isPersonaXScenarioId(undefined)).toBe(false);
  });
  it('exposes escaped LIKE prefix patterns', () => {
    expect(PERSONA_X_LIKE_PATTERNS).toHaveLength(2);
  });
});

describe('feedback aggregation excludes PersonaX by default', () => {
  async function seed() {
    const s = new MemConversationsStorage();
    const base = { userId: 'u1', scenarioName: 'x', messages: [] as any };
    const rp = await s.createConversation({ ...base, scenarioId: 'scenario-1' } as any);
    const px = await s.createConversation({ ...base, scenarioId: '__mbti_persona__:INTJ' } as any);
    for (const c of [rp, px]) {
      await s.createFeedback({ conversationId: c.id, overallScore: 80, scores: [], detailedFeedback: {} } as any);
    }
    return { s, rp, px };
  }
  it('user feedbacks', async () => {
    const { s, rp, px } = await seed();
    expect((await s.getUserFeedbacks('u1')).map(f => f.conversationId)).toEqual([rp.id]);
    expect(await s.getUserFeedbacks('u1', { includePersonaX: true })).toHaveLength(2);
    expect(px.id).toBeTruthy();
  });
  it('all feedbacks', async () => {
    const { s, rp } = await seed();
    expect((await s.getAllFeedbacks()).map(f => f.conversationId)).toEqual([rp.id]);
    expect(await s.getAllFeedbacks({ includePersonaX: true })).toHaveLength(2);
  });
});

describe('PersonaX first-greeting rule', () => {
  it('uses the shared helper for every PersonaX type', () => {
    const src = readFileSync('server/services/voice/clientMessageHandler.ts', 'utf8');
    expect(src).toMatch(/isPersonaX = isPersonaXScenarioId\(session\.scenarioId\)/);
    expect(['__free_chat__', '__user_persona__:1', '__mbti_persona__:ENFP'].every(isPersonaXScenarioId)).toBe(true);
  });
});

describe('emotion stats default and HR routes', () => {
  it('emotion routes default to roleplay (mbti) unless explicitly requested', () => {
    const src = readFileSync('server/routes/analytics.ts', 'utf8');
    expect(src).not.toMatch(/personaTypeParam === 'mbti' \? 'mbti' : 'all'/);
  });
  it('HR analytics uses default-exclusion feedback queries', () => {
    const src = readFileSync('server/routes/hrAnalytics.ts', 'utf8');
    expect(src).not.toMatch(/includePersonaX/);
  });
});

describe('emotion stats personaType condition', () => {
  it('targets scenario_runs.scenario_id and the mbti stats query applies it', () => {
    const src = readFileSync('server/storage/sessions.ts', 'utf8');
    expect(src).toMatch(/like\(scenarioRuns\.scenarioId, p\)/);
    expect(src).toMatch(/eq\(scenarioRuns\.scenarioId, PERSONA_X_FREE_CHAT_ID\)/);
    const mbti = src.slice(src.indexOf('async getEmotionStatsByMbti'));
    expect(mbti.slice(0, 600)).toContain("personaTypeCondition('mbti')");
  });
  it('escapes LIKE wildcards in prefix patterns', () => {
    expect(PERSONA_X_LIKE_PATTERNS[0]).toBe('\\_\\_user\\_persona\\_\\_:%');
  });
});
