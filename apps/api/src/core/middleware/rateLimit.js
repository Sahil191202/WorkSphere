import rateLimit from 'express-rate-limit';
import { env } from '../../config/env.js';
import { TooManyRequestsError } from '../errors/AppError.js';

/**
 * Creates a configurable rate limiter returning WorkSphere's standard 429 error envelope.
 * Note: Uses in-memory store in Phase 3; will be backed by Redis store in Phase 6.
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  message = 'Too many requests, please try again later',
  skipInTest = true,
} = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => skipInTest && env.NODE_ENV === 'test' && process.env.FORCE_RATE_LIMIT !== 'true',
    handler: (_req, _res, next) => {
      next(new TooManyRequestsError(message));
    },
  });
}
