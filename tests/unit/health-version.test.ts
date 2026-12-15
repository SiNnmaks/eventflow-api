import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import type { AppConfig } from '../../src/shared/config/env.js';

const config = (storage: 'memory' | 'postgres'): AppConfig => ({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: 0,
  LOG_LEVEL: 'silent',
  STORAGE_MODE: storage,
  DATABASE_URL: 'postgres://eventflow:eventflow@127.0.0.1:1/eventflow_test',
  APP_VERSION: '1.0.0',
  APP_COMMIT_SHA: 'abc123',
});

describe('public health and version endpoints', () => {
  it('returns version and memory readiness without user headers', async () => {
    const app = await buildApp(config('memory'));
    try {
      const version = await app.inject('/version');
      expect(version.statusCode).toBe(200);
      expect(version.json()).toEqual({
        service: 'eventflow-api',
        version: '1.0.0',
        commitSha: 'abc123',
        environment: 'test',
      });
      const health = await app.inject('/health');
      expect(health.statusCode).toBe(200);
      expect(health.json()).toMatchObject({
        status: 'ok',
        db: { reachable: true, latencyMs: 0 },
      });
    } finally {
      await app.close();
    }
  });

  it('returns 503 when PostgreSQL is unreachable', async () => {
    const app = await buildApp(config('postgres'));
    try {
      const response = await app.inject('/health');
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        status: 'degraded',
        db: { reachable: false, latencyMs: null },
      });
    } finally {
      await app.close();
    }
  });
});
