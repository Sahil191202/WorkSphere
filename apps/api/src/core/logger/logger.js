import pino from 'pino';
import { env } from '../../config/env.js';

const transport =
  env.NODE_ENV === 'development'
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      }
    : undefined;

/**
 * Application-wide structured JSON logger.
 * Automatically redacts sensitive credentials from logged objects.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: {
    service: 'worksphere-api',
    env: env.NODE_ENV,
  },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.passwordHash',
      '*.refreshToken',
      '*.token',
    ],
    censor: '[REDACTED]',
  },
  transport,
});
