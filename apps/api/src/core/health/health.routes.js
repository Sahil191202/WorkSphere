import { Router } from 'express';
import { isDatabaseReady, pingDatabase } from '../database/mongoose.js';
import { ServiceUnavailableError } from '../errors/AppError.js';
import { sendSuccess } from '../utils/response.js';

export function createHealthRouter() {
  const router = Router();

  /**
   * Liveness probe: verifies the Node.js event loop can respond to HTTP.
   * Deliberately does NOT check external dependencies (DB/Redis) so a transient
   * DB outage does not cause an orchestrator to kill-loop healthy API containers.
   */
  router.get('/live', (_req, res) => {
    sendSuccess(res, {
      data: {
        status: 'alive',
        uptimeSeconds: Math.floor(process.uptime()),
      },
    });
  });

  /**
   * Readiness probe: verifies critical dependencies (MongoDB) are reachable
   * before Nginx/Load Balancers route client traffic to this instance.
   */
  router.get('/ready', async (_req, res, next) => {
    try {
      if (!isDatabaseReady()) {
        return next(new ServiceUnavailableError('Database connection is not ready'));
      }
      await pingDatabase();
      return sendSuccess(res, {
        data: {
          status: 'ready',
          checks: {
            mongodb: 'up',
          },
        },
      });
    } catch (_err) {
      return next(new ServiceUnavailableError('Database health check failed'));
    }
  });

  return router;
}
