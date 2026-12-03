import { ForbiddenError } from '../errors/AppError.js';

/**
 * Enforces granular PBAC permission checks against the verified req.tenant context.
 */
export function requirePermission(permission) {
  return (req, _res, next) => {
    if (!req.tenant?.permissions?.has(permission)) {
      return next(
        new ForbiddenError(
          `Missing required permission: ${permission}`,
          'INSUFFICIENT_PERMISSIONS'
        )
      );
    }
    return next();
  };
}
