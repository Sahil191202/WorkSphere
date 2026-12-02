import { UnauthorizedError } from '../errors/AppError.js';
import { verifyAccessToken } from '../utils/crypto.js';
import { authRepository } from '../../modules/auth/auth.repository.js';

/**
 * Verifies the Bearer Access JWT and ensures the bound Session is still active.
 * Checking session revocation guarantees immediate logout/revocation rather than
 * waiting for the 15-minute access token to expire.
 */
export async function authenticate(req, _res, next) {
  const authHeader = req.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new UnauthorizedError('Missing or invalid Authorization header', 'UNAUTHORIZED'));
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return next(new UnauthorizedError('Missing access token', 'UNAUTHORIZED'));
  }

  const payload = verifyAccessToken(token);
  if (!payload?.sub || !payload?.sid) {
    return next(new UnauthorizedError('Malformed access token claims', 'INVALID_ACCESS_TOKEN'));
  }

  const activeSession = await authRepository.findActiveSessionById(payload.sid);
  if (!activeSession || String(activeSession.userId) !== String(payload.sub)) {
    return next(new UnauthorizedError('Session has been revoked or expired', 'SESSION_REVOKED'));
  }

  req.user = {
    id: String(payload.sub),
    sessionId: String(payload.sid),
    isSuperAdmin: Boolean(payload.isSuperAdmin),
  };

  return next();
}
