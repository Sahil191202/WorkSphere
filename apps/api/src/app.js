import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { createHealthRouter } from './core/health/health.routes.js';
import { logger } from './core/logger/logger.js';
import { errorHandler, notFoundHandler } from './core/middleware/errorHandler.js';
import { requestIdMiddleware } from './core/middleware/requestId.js';
import { sanitizeInput } from './core/middleware/sanitize.js';
import { sendSuccess } from './core/utils/response.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createChatRouter } from './modules/chat/chat.routes.js';
import { createProjectRouter } from './modules/projects/project.routes.js';
import { createProjectTasksRouter, createTaskRouter } from './modules/tasks/task.routes.js';
import { createTeamRouter } from './modules/teams/team.routes.js';
import { createTenantRouter } from './modules/tenants/tenant.routes.js';
import { createUserRouter } from './modules/users/user.routes.js';

/**
 * Builds and configures the Express application without binding to a network port.
 * Keeping app construction separate from server.listen() enables fast Supertest integration tests.
 */
export function createApp({ authService, tenantService } = {}) {
  const app = express();

  // Trust first proxy hop (Nginx) so req.ip and secure cookies behave accurately
  app.set('trust proxy', 1);

  // 1. Correlation ID + Structured HTTP logging
  app.use(requestIdMiddleware);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    })
  );

  // 2. Security headers, CORS, body parsing limits, cookies, and NoSQL operator sanitization
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());
  app.use(sanitizeInput);

  // 3. Health endpoints (outside /api/v1 prefix for Nginx/infra probes)
  app.use('/health', createHealthRouter());

  // 4. Versioned API v1 routes
  app.get('/api/v1', (_req, res) => {
    sendSuccess(res, {
      data: {
        name: 'WorkSphere API',
        version: 'v1',
        status: 'operational',
      },
    });
  });

  app.use('/api/v1/auth', createAuthRouter({ authService }));
  app.use('/api/v1/users', createUserRouter());
  app.use('/api/v1/orgs/:orgId/teams', createTeamRouter());
  app.use('/api/v1/orgs/:orgId/projects/:projectId/tasks', createProjectTasksRouter());
  app.use('/api/v1/orgs/:orgId/projects', createProjectRouter());
  app.use('/api/v1/orgs/:orgId/tasks', createTaskRouter());
  app.use('/api/v1/orgs/:orgId/channels', createChatRouter());
  app.use('/api/v1/orgs', createTenantRouter({ tenantService }));

  // 5. Fallback 404 & centralized error normalization
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
