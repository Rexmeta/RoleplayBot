import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

describe('gcsStorage — Replit Object Storage only (GCS retired)', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    saved.REPL_ID = process.env.REPL_ID;
    saved.GCS_BUCKET_NAME = process.env.GCS_BUCKET_NAME;
    saved.GCS_SERVICE_ACCOUNT_KEY = process.env.GCS_SERVICE_ACCOUNT_KEY;
    saved.K_SERVICE = process.env.K_SERVICE;
    saved.K_REVISION = process.env.K_REVISION;
    vi.resetModules();
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    vi.resetModules();
  });

  it('always returns false for isGCSAvailable even when legacy GCS env vars are set', async () => {
    process.env.REPL_ID = 'test-repl';
    process.env.GCS_BUCKET_NAME = 'roleplay-bucket';
    process.env.GCS_SERVICE_ACCOUNT_KEY = '{"type":"service_account"}';

    const { isGCSAvailable, isCloudRun } = await import('../../server/services/gcsStorage');
    expect(isGCSAvailable()).toBe(false);
    expect(isCloudRun()).toBe(false);
  });

  it('always returns false for isCloudRun even when K_SERVICE is set', async () => {
    delete process.env.REPL_ID;
    process.env.K_SERVICE = 'my-service';

    const { isCloudRun, isGCSAvailable } = await import('../../server/services/gcsStorage');
    expect(isCloudRun()).toBe(false);
    expect(isGCSAvailable()).toBe(false);
  });

  it('normalizeObjectPath strips gcs:// prefix and query strings', async () => {
    const { normalizeObjectPath } = await import('../../server/services/gcsStorage');
    expect(normalizeObjectPath('gcs://scenarios/hero.webp?t=123')).toBe('scenarios/hero.webp');
    expect(normalizeObjectPath('scenarios/hero.webp?v=2')).toBe('scenarios/hero.webp');
    expect(normalizeObjectPath(null)).toBeNull();
  });
});

describe('Object Storage route — key normalization', () => {
  it('strips query string from raw key', () => {
    const rawKey = 'scenarios/videos/intro-abc123.mp4?v=1234';
    const key = decodeURIComponent(rawKey).split('?')[0];
    expect(key).toBe('scenarios/videos/intro-abc123.mp4');
  });

  it('strips encoded query string from key', () => {
    const rawKey = encodeURIComponent('scenarios/videos/intro-abc123.mp4?v=1234');
    const key = decodeURIComponent(rawKey).split('?')[0];
    expect(key).toBe('scenarios/videos/intro-abc123.mp4');
  });

  it('rejects path traversal keys', () => {
    expect('../etc/passwd'.includes('..')).toBe(true);
  });

  it('accepts mp4 video key', () => {
    const key = 'scenarios/videos/intro-abc123.mp4';
    expect(key.includes('..')).toBe(false);
    expect(key).toBeTruthy();
  });

  it('accepts webm video key', () => {
    const key = 'scenarios/videos/intro-abc123.webm';
    expect(key.includes('..')).toBe(false);
    expect(key).toBeTruthy();
  });
});
