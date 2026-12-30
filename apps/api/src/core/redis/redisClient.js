import Redis from 'ioredis';
import { env } from '../../config/env.js';
import { logger } from '../logger/logger.js';

/**
 * Attempts to establish a Redis client with a fast fail-open connect timeout
 * so local environments without Redis running degrade gracefully to in-memory adapters.
 */
export async function createOptionalRedisClient(name = 'default') {
  const client = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 1000,
    retryStrategy: () => null,
  });

  client.on('error', (err) => {
    logger.debug({ client: name, err: err.message }, 'Optional Redis client notice');
  });

  try {
    await client.connect();
    await client.ping();
    logger.info({ client: name }, 'Redis connected');
    return client;
  } catch (err) {
    logger.warn({ client: name, reason: err.message }, 'Redis unavailable; using in-memory fallback');
    client.disconnect();
    return null;
  }
}
