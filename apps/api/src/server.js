import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './core/database/mongoose.js';
import { logger } from './core/logger/logger.js';
import { createOptionalRedisClient } from './core/redis/redisClient.js';
import { initSocketServer } from './sockets/socketServer.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function bootstrap() {
  await connectDatabase(env.MONGO_URI);

  const [redisPubClient, redisSubClient, presenceRedisClient] = await Promise.all([
    createOptionalRedisClient('socket-pub'),
    createOptionalRedisClient('socket-sub'),
    createOptionalRedisClient('presence'),
  ]);

  const app = createApp();
  const server = http.createServer(app);
  const io = initSocketServer(server, {
    redisPubClient: redisPubClient && redisSubClient ? redisPubClient : null,
    redisSubClient: redisPubClient && redisSubClient ? redisSubClient : null,
    presenceRedisClient,
  });

  app.set('io', io);

  server.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'WorkSphere API listening');
  });

  let shuttingDown = false;

  const gracefulShutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info({ signal }, 'Graceful shutdown initiated');

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    io.close();

    server.close(async (closeErr) => {
      if (closeErr) {
        logger.error({ err: closeErr }, 'Error closing HTTP server');
      }
      try {
        await Promise.allSettled([
          disconnectDatabase(),
          redisPubClient?.quit(),
          redisSubClient?.quit(),
          presenceRedisClient?.quit(),
        ]);
        logger.info('Clean shutdown complete');
        process.exit(closeErr ? 1 : 0);
      } catch (dbErr) {
        logger.error({ err: dbErr }, 'Error disconnecting resources during shutdown');
        process.exit(1);
      }
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Fatal error during API startup');
  process.exit(1);
});
