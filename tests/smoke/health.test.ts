import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';

describe('GET /health', () => {
  it('returns the application status and all domain modules', async () => {
    const app = buildApp({ logger: false });

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'ok',
      modules: ['venues', 'services', 'events', 'bookings'],
    });
    await app.close();
  });
});
