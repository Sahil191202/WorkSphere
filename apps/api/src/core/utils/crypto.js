import crypto from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { UnauthorizedError } from '../errors/AppError.js';

const scryptAsync = promisify(crypto.scrypt);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

/**
 * Hashes a plaintext password using Node's native memory-hard scrypt KDF.
 * Encodes algorithm parameters alongside salt and derived key for future upgrades.
 */
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64');
  const derivedKey = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });

  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derivedKey.toString('base64')}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash in constant time.
 */
export async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') {
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }

  const [, nStr, rStr, pStr, salt, expectedB64] = parts;
  const N = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }

  const expectedBuffer = Buffer.from(expectedB64, 'base64');
  const derivedKey = await scryptAsync(password, salt, expectedBuffer.length, { N, r, p });

  if (derivedKey.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(derivedKey, expectedBuffer);
}

/**
 * Generates a cryptographically strong URL-safe opaque token (refresh, email verify, reset).
 */
export function generateOpaqueToken(byteLength = 32) {
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * Computes a deterministic SHA-256 hex digest for storing opaque tokens safely in MongoDB.
 */
export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Signs a short-lived identity-only Access JWT.
 * Tenant roles are intentionally excluded and resolved live per request.
 */
export function signAccessToken({ userId, sessionId, isSuperAdmin = false }) {
  return jwt.sign(
    {
      sub: String(userId),
      sid: String(sessionId),
      isSuperAdmin: Boolean(isSuperAdmin),
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
      issuer: 'worksphere-api',
      audience: 'worksphere-client',
    }
  );
}

/**
 * Verifies an Access JWT with strict algorithm/issuer/audience checks.
 */
export function verifyAccessToken(token) {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: 'worksphere-api',
      audience: 'worksphere-client',
    });
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      throw new UnauthorizedError('Access token expired', 'ACCESS_TOKEN_EXPIRED');
    }
    throw new UnauthorizedError('Invalid access token', 'INVALID_ACCESS_TOKEN');
  }
}
