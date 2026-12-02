import { env } from '../../config/env.js';
import { sendSuccess } from '../../core/utils/response.js';
import { authService as defaultAuthService } from './auth.service.js';

const REFRESH_COOKIE_NAME = 'ws_refresh_token';

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  };
}

export function createAuthController(service = defaultAuthService) {
  return {
    async register(req, res) {
      const { user } = await service.register(req.validated.body);
      sendSuccess(res, { statusCode: 201, data: { user } });
    },

    async verifyEmail(req, res) {
      const { user } = await service.verifyEmail(req.validated.body);
      sendSuccess(res, { data: { user } });
    },

    async login(req, res) {
      const result = await service.login({
        ...req.validated.body,
        userAgent: req.get('user-agent'),
        ipAddress: req.ip,
      });

      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

      sendSuccess(res, {
        data: {
          user: result.user,
          accessToken: result.accessToken,
        },
      });
    },

    async refresh(req, res) {
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
      const result = await service.refresh({
        refreshToken: rawToken,
        userAgent: req.get('user-agent'),
        ipAddress: req.ip,
      });

      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

      sendSuccess(res, {
        data: {
          accessToken: result.accessToken,
        },
      });
    },

    async logout(req, res) {
      await service.logout({
        sessionId: req.user.sessionId,
        userId: req.user.id,
      });

      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
      sendSuccess(res, { data: { loggedOut: true } });
    },

    async forgotPassword(req, res) {
      await service.forgotPassword(req.validated.body);
      sendSuccess(res, {
        data: {
          message: 'If an account with that email exists, password reset instructions have been sent.',
        },
      });
    },

    async resetPassword(req, res) {
      await service.resetPassword(req.validated.body);
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
      sendSuccess(res, { data: { passwordReset: true } });
    },

    async listSessions(req, res) {
      const sessions = await service.listSessions({
        userId: req.user.id,
        currentSessionId: req.user.sessionId,
      });
      sendSuccess(res, { data: { sessions } });
    },

    async revokeSession(req, res) {
      await service.revokeSession({
        userId: req.user.id,
        sessionId: req.validated.params.sessionId,
      });
      sendSuccess(res, { data: { revoked: true } });
    },
  };
}
