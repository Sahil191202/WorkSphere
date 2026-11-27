import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../src/core/errors/AppError.js';
import { stripDangerousKeys } from '../../src/core/middleware/sanitize.js';

describe('Environment validation (parseEnv)', () => {
  const validEnv = {
    NODE_ENV: 'development',
    PORT: '4000',
    LOG_LEVEL: 'debug',
    CORS_ORIGINS: 'http://localhost:5173, https://app.worksphere.local',
    MONGO_URI: 'mongodb://127.0.0.1:27017/worksphere?replicaSet=rs0',
    REDIS_URL: 'redis://127.0.0.1:6379',
    JWT_ACCESS_SECRET: 'a-very-secure-secret-key-at-least-32-chars',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_DAYS: '7',
  };

  it('parses valid config, splits CORS_ORIGINS, and freezes result', () => {
    const parsed = parseEnv(validEnv);
    expect(parsed.PORT).toBe(4000);
    expect(parsed.CORS_ORIGINS).toEqual([
      'http://localhost:5173',
      'https://app.worksphere.local',
    ]);
    expect(Object.isFrozen(parsed)).toBe(true);
  });

  it('throws when JWT_ACCESS_SECRET is shorter than 32 characters', () => {
    expect(() =>
      parseEnv({ ...validEnv, JWT_ACCESS_SECRET: 'too-short' })
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('throws when MONGO_URI is not a mongodb connection string', () => {
    expect(() =>
      parseEnv({ ...validEnv, MONGO_URI: 'postgres://localhost/db' })
    ).toThrow(/MONGO_URI/);
  });
});

describe('NoSQL injection & prototype sanitization', () => {
  it('strips $ operators, dotted keys, and prototype keys recursively', () => {
    const malicious = JSON.parse(
      '{"email":{"$ne":null},"role":"EMPLOYEE","nested":{"$gt":"","ok":1},"a.b":"x","__proto__":{"admin":true},"items":[{"$where":"1==1","name":"safe"}]}'
    );

    const cleaned = stripDangerousKeys(malicious);

    expect(cleaned).toEqual({
      email: {},
      role: 'EMPLOYEE',
      nested: { ok: 1 },
      items: [{ name: 'safe' }],
    });
    expect(({}).admin).toBeUndefined();
  });
});

describe('AppError hierarchy', () => {
  it('marks operational errors with HTTP status and machine code', () => {
    const err = new ConflictError('Stale task version', 'CONFLICT_STALE_VERSION', {
      currentVersion: 4,
    });
    expect(err.statusCode).toBe(409);
    expect(err.code).toBe('CONFLICT_STALE_VERSION');
    expect(err.isOperational).toBe(true);
    expect(new BadRequestError().statusCode).toBe(400);
    expect(new NotFoundError().statusCode).toBe(404);
  });
});
