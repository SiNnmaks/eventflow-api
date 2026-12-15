import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/shared/config/env.js';

describe('application module autoloading', () => {
  it('returns memory readiness from GET /health', async () => {
    const app = await buildApp({ ...loadEnv(), LOG_LEVEL: 'silent' });

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'ok',
      db: { reachable: true, latencyMs: 0 },
    });
    await app.close();
  });

  it('mounts each module under /api/v1 and does not keep the old prefix', async () => {
    const app = await buildApp({ ...loadEnv(), LOG_LEVEL: 'silent' });
    const moduleNames = ['venues', 'services', 'events', 'bookings'];

    for (const moduleName of moduleNames) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/${moduleName}`,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([]);
    }

    const oldPrefixResponse = await app.inject({
      method: 'GET',
      url: '/venues',
    });
    expect(oldPrefixResponse.statusCode).toBe(404);
    await app.close();
  });
});
