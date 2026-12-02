import { Router } from 'express';
import { authenticate } from '../../core/middleware/authenticate.js';
import { createRateLimiter } from '../../core/middleware/rateLimit.js';
import { validate } from '../../core/middleware/validate.js';
import { createAuthController } from './auth.controller.js';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  sessionIdParamSchema,
  verifyEmailSchema,
} from './auth.schemas.js';

export function createAuthRouter({ authService } = {}) {
  const router = Router();
  const controller = createAuthController(authService);

  const authRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Too many authentication attempts. Please try again later.',
  });

  router.post('/register', authRateLimiter, validate(registerSchema), controller.register);
  router.post('/verify-email', authRateLimiter, validate(verifyEmailSchema), controller.verifyEmail);
  router.post('/login', authRateLimiter, validate(loginSchema), controller.login);
  router.post('/refresh', authRateLimiter, controller.refresh);
  router.post(
    '/forgot-password',
    authRateLimiter,
    validate(forgotPasswordSchema),
    controller.forgotPassword
  );
  router.post(
    '/reset-password',
    authRateLimiter,
    validate(resetPasswordSchema),
    controller.resetPassword
  );

  // Authenticated session endpoints
  router.post('/logout', authenticate, controller.logout);
  router.get('/sessions', authenticate, controller.listSessions);
  router.delete(
    '/sessions/:sessionId',
    authenticate,
    validate(sessionIdParamSchema),
    controller.revokeSession
  );

  return router;
}
