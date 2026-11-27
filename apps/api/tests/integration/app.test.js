import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

describe('API Foundation Integration Tests', () => {
  const app = createApp();

  it('GET /health/live returns 200 and generates X-Request-Id', async () => {
    const res = await request(app).get('/health/live');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toMatch(/^req_/);
    expect(res.body).toMatchObject({
      success: true,
      data: {
        status: 'alive',
      },
      requestId: res.headers['x-request-id'],
    });
  });

  it('preserves valid X-Request-Id and rejects unsafe incoming request IDs', async () => {
    const safeRes = await request(app)
      .get('/health/live')
      .set('X-Request-Id', 'trace_abc12345');
    expect(safeRes.headers['x-request-id']).toBe('trace_abc12345');

    const unsafeRes = await request(app)
      .get('/health/live')
      .set('X-Request-Id', 'bad id with spaces');
    expect(unsafeRes.headers['x-request-id']).toMatch(/^req_/);
  });

  it('GET /health/ready returns 503 when MongoDB is disconnected', async () => {
    const res = await request(app).get('/health/ready');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('GET /api/v1 returns operational metadata', async () => {
    const res = await request(app).get('/api/v1');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      name: 'WorkSphere API',
      version: 'v1',
      status: 'operational',
    });
  });

  it('returns standardized 404 envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/unknown-endpoint');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: 'ROUTE_NOT_FOUND',
      },
    });
    expect(res.body.requestId).toBeTruthy();
  });

  it('returns 400 INVALID_JSON on malformed JSON payload', async () => {
    const res = await request(app)
      .post('/api/v1/anything')
      .set('Content-Type', 'application/json')
      .send('{"brokenJson": ');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('handles query string containing $ operator safely on Express 5', async () => {
    const res = await request(app).get('/api/v1?status[$ne]=DONE');
    expect(res.status).toBe(200);
  });
});
