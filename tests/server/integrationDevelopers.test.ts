import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

function q(rows: any[]) {
  const o: any = {
    then: (r: any, j?: any) => Promise.resolve(rows).then(r, j),
    catch: (f: any) => Promise.resolve(rows).catch(f),
    limit: (n: number) => q(rows.slice(0, n)),
    orderBy: () => q(rows),
    returning: () => q(rows),
  };
  return o;
}

const state = vi.hoisted(() => ({ queue: [] as any[][], updates: [] as any[], inserts: [] as any[] }));

vi.mock('../../server/storage', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => q(state.queue.shift() ?? []) }) }),
    insert: () => ({ values: (v: any) => { state.inserts.push(v); return q(state.queue.shift() ?? []); } }),
    update: () => ({ set: (v: any) => { state.updates.push(v); return { where: () => q(state.queue.shift() ?? []) }; } }),
    delete: () => ({ where: () => q([]) }),
  },
  storage: { getUser: vi.fn().mockResolvedValue({ organizationId: 'org1' }), getSystemSetting: vi.fn().mockResolvedValue(undefined), upsertSystemSetting: vi.fn() },
}));
vi.mock('../../server/services/scenarioAccess', () => ({ getMemberAccessibleCategoryIds: vi.fn().mockResolvedValue(null) }));
vi.mock('../../server/middleware/authMiddleware', () => ({
  isSystemAdmin: (_req: any, _res: any, next: any) => next(),
}));

import { integrationRouter, adminIntegrationRouter } from '../../server/routes/integrationDevelopers';

function app() {
  const a = express();
  a.use(express.json());
  a.use((req: any, _res, next) => { req.user = { id: 'u1' }; next(); });
  a.use('/api/integration', integrationRouter);
  a.use('/api/admin/integration-developers', adminIntegrationRouter);
  a.use((err: any, _req: any, res: any, _next: any) => res.status(err.status ?? 500).json({ message: err.message }));
  return a;
}

const account = (over: any = {}) => ({ userId: 'u1', status: 'pending', allowedScenarioIds: [], maxActiveKeys: 3, ...over });

describe('integration developer routes', () => {
  beforeEach(() => { state.queue.length = 0; state.updates.length = 0; state.inserts.length = 0; });

  it('blocks key creation before admin approval', async () => {
    state.queue.push([account()]);
    const res = await request(app()).post('/api/integration/keys').send({ name: 'k' });
    expect(res.status).toBe(403);
    expect(state.inserts).toHaveLength(0);
  });

  it('blocks key creation when no application exists', async () => {
    state.queue.push([]);
    const res = await request(app()).post('/api/integration/keys').send({ name: 'k' });
    expect(res.status).toBe(403);
  });

  it('issues keys with only the fixed low-privilege scopes and ignores requested scopes', async () => {
    state.queue.push([account({ status: 'approved', allowedScenarioIds: ['s1'] })], [{ id: 's1', title: 'S', categoryId: 'c1', isPublic: true, isExternalPublic: false }], [], [{ id: 'k1', name: 'k', scopes: [], allowedOrigins: [], isActive: true }]);
    const res = await request(app()).post('/api/integration/keys').send({ name: 'k', scopes: ['webhooks:manage'], rateLimitPerMinute: 9999 });
    expect(res.status).toBe(201);
    expect(res.body.apiKey).toBeTruthy();
    const keyInsert = state.inserts[0];
    expect(keyInsert.scopes).toEqual(['scenarios:read', 'personas:read', 'sessions:create', 'sessions:read']);
    expect(keyInsert.rateLimitPerMinute).toBe(60);
    expect(keyInsert.ownerUserId).toBe('u1');
  });

  it('enforces the live key cap', async () => {
    state.queue.push([account({ status: 'approved', maxActiveKeys: 1, allowedScenarioIds: ['s1'] })], [{ id: 's1', title: 'S', categoryId: 'c1', isPublic: true, isExternalPublic: false }], [{ id: 'a', expiresAt: null }]);
    const res = await request(app()).post('/api/integration/keys').send({ name: 'k' });
    expect(res.status).toBe(409);
  });

  it("cannot revoke another user's key", async () => {
    state.queue.push([]);
    const res = await request(app()).post('/api/integration/keys/other/revoke').send({});
    expect(res.status).toBe(404);
    expect(state.updates).toHaveLength(0);
  });

  it('allows key creation without a selection because external scenarios are always included', async () => {
    state.queue.push([account({ status: 'approved' })], [{ id: 's1', title: 'S', categoryId: 'c1', isPublic: true, isExternalPublic: false }], [], [{ id: 'k1', name: 'k', scopes: [], allowedOrigins: [], isActive: true }]);
    const res = await request(app()).post('/api/integration/keys').send({ name: 'k' });
    expect(res.status).toBe(201);
  });

  it('rejects selecting scenarios outside the admin-defined pool', async () => {
    state.queue.push([account()], [{ id: 's1', title: 'S', categoryId: 'c1', isPublic: true, isExternalPublic: false }]);
    const res = await request(app()).put('/api/integration/scenarios').send({ scenarioIds: ['not-allowed'] });
    expect(res.status).toBe(400);
  });

  it('saves a selection that is inside the pool', async () => {
    state.queue.push([account()], [{ id: 's1', title: 'S', categoryId: 'c1', isPublic: true, isExternalPublic: false }], [], []);
    const res = await request(app()).put('/api/integration/scenarios').send({ scenarioIds: ['s1'] });
    expect(res.status).toBe(200);
    expect(res.body.selectedIds).toEqual(['s1']);
  });

  it('revokes active keys when suspended', async () => {
    state.queue.push([account({ status: 'approved' })], [account({ status: 'suspended' })], [{ id: 'k1' }, { id: 'k2' }]);
    const res = await request(app()).patch('/api/admin/integration-developers/u1').send({ status: 'suspended' });
    expect(res.status).toBe(200);
    expect(res.body.revokedKeys).toBe(2);
  });
});
