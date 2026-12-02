import { describe, expect, it } from 'vitest';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
} from '../../src/core/utils/crypto.js';

describe('Crypto & Token Utilities', () => {
  it('hashes and verifies passwords with scrypt including >72-byte passphrases', async () => {
    const longPassword = 'correct-horse-battery-staple-'.repeat(4); // 116 chars (> bcrypt 72-byte cap)
    const hashed = await hashPassword(longPassword);

    expect(hashed.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(await verifyPassword(longPassword, hashed)).toBe(true);
    expect(await verifyPassword(`${longPassword}x`, hashed)).toBe(false);
    expect(await verifyPassword('short', 'malformed-hash')).toBe(false);
  });

  it('hashes opaque tokens deterministically via SHA-256', () => {
    const raw = generateOpaqueToken(32);
    expect(raw.length).toBeGreaterThanOrEqual(40);
    expect(hashToken(raw)).toHaveLength(64);
    expect(hashToken(raw)).toBe(hashToken(raw));
  });

  it('signs and verifies identity-only Access JWTs', () => {
    const jwt = signAccessToken({
      userId: '65f000000000000000000001',
      sessionId: '65f000000000000000000002',
      isSuperAdmin: false,
    });

    const claims = verifyAccessToken(jwt);
    expect(claims.sub).toBe('65f000000000000000000001');
    expect(claims.sid).toBe('65f000000000000000000002');
    expect(claims.isSuperAdmin).toBe(false);
    expect(() => verifyAccessToken(`${jwt}tampered`)).toThrow();
  });
});
