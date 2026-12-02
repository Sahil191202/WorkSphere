import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../../core/errors/AppError.js';
import { logger } from '../../core/logger/logger.js';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  signAccessToken,
  verifyPassword,
} from '../../core/utils/crypto.js';
import { userRepository } from '../users/user.repository.js';
import { authRepository } from './auth.repository.js';

const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

// Precomputed dummy scrypt hash so failed logins for unknown emails still pay KDF time,
// preventing timing side-channels from leaking registered email addresses.
const DUMMY_SCRYPT_HASH =
  'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';

/**
 * Default mailer port logs delivery metadata in dev and is replaced by
 * the BullMQ email queue producer in Phase 6.
 */
const defaultMailer = {
  async sendEmailVerification({ email }) {
    logger.info({ email }, 'Queued email verification dispatch (stub)');
  },
  async sendPasswordReset({ email }) {
    logger.info({ email }, 'Queued password reset dispatch (stub)');
  },
};

function getRefreshExpiryDate() {
  return new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);
}

export function createAuthService({ mailer = defaultMailer } = {}) {
  return {
    async register({ name, email, password }) {
      const existing = await userRepository.findByEmail(email);
      if (existing) {
        throw new ConflictError('An account with this email already exists', 'EMAIL_IN_USE');
      }

      const passwordHash = await hashPassword(password);
      const rawVerifyToken = generateOpaqueToken(32);

      const user = await userRepository.create({
        name,
        email,
        passwordHash,
        isEmailVerified: false,
        emailVerificationTokenHash: hashToken(rawVerifyToken),
        emailVerificationExpiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS),
      });

      await mailer.sendEmailVerification({
        userId: user._id,
        email: user.email,
        name: user.name,
        token: rawVerifyToken,
      });

      return { user };
    },

    async verifyEmail({ token }) {
      const user = await userRepository.findByVerificationTokenHash(hashToken(token));
      if (!user) {
        throw new BadRequestError(
          'Email verification token is invalid or expired',
          'INVALID_VERIFICATION_TOKEN'
        );
      }

      const updated = await userRepository.updateById(user._id, {
        $set: {
          isEmailVerified: true,
          emailVerificationTokenHash: null,
          emailVerificationExpiresAt: null,
        },
      });

      return { user: updated };
    },

    async login({ email, password, userAgent = 'unknown', ipAddress = 'unknown' }) {
      const user = await userRepository.findByEmail(email, { includeSecrets: true });
      const hashToCheck = user ? user.passwordHash : DUMMY_SCRYPT_HASH;
      const passwordValid = await verifyPassword(password, hashToCheck);

      if (!user || !passwordValid) {
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      const rawRefreshToken = generateOpaqueToken(48);
      const tokenFamilyId = crypto.randomUUID();

      const session = await authRepository.createSession({
        userId: user._id,
        tokenFamilyId,
        refreshTokenHash: hashToken(rawRefreshToken),
        userAgent: String(userAgent).slice(0, 512),
        ipAddress: String(ipAddress).slice(0, 64),
        expiresAt: getRefreshExpiryDate(),
      });

      await userRepository.updateById(user._id, { $set: { lastLoginAt: new Date() } });

      const accessToken = signAccessToken({
        userId: user._id,
        sessionId: session._id,
        isSuperAdmin: user.isSuperAdmin,
      });

      return {
        user: user.toJSON(),
        accessToken,
        refreshToken: rawRefreshToken,
        sessionId: String(session._id),
      };
    },

    async refresh({ refreshToken, userAgent = 'unknown', ipAddress = 'unknown' }) {
      if (!refreshToken) {
        throw new UnauthorizedError('Refresh token missing', 'REFRESH_TOKEN_MISSING');
      }

      const existingSession = await authRepository.findSessionByTokenHash(hashToken(refreshToken));
      if (!existingSession) {
        throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
      }

      // Reuse detection: if an already-rotated token is presented again, assume theft
      // and revoke every active session belonging to this token family immediately.
      if (existingSession.isRevoked) {
        if (existingSession.revokedReason === 'ROTATED') {
          await authRepository.revokeTokenFamily(
            existingSession.tokenFamilyId,
            'TOKEN_REUSE_DETECTED'
          );
          logger.warn(
            { userId: existingSession.userId, tokenFamilyId: existingSession.tokenFamilyId },
            'Refresh token reuse detected; revoked entire token family'
          );
        }
        throw new UnauthorizedError('Refresh token has been revoked', 'REFRESH_TOKEN_REVOKED');
      }

      if (existingSession.expiresAt <= new Date()) {
        throw new UnauthorizedError('Refresh token expired', 'REFRESH_TOKEN_EXPIRED');
      }

      // Atomic compare-and-set prevents two parallel refresh requests from both minting tokens.
      const consumed = await authRepository.consumeSessionForRotation(existingSession._id);
      if (!consumed) {
        await authRepository.revokeTokenFamily(
          existingSession.tokenFamilyId,
          'TOKEN_REUSE_DETECTED'
        );
        throw new UnauthorizedError('Refresh token concurrent reuse detected', 'REFRESH_TOKEN_REVOKED');
      }

      const user = await userRepository.findById(existingSession.userId);
      if (!user) {
        throw new UnauthorizedError('User no longer exists', 'UNAUTHORIZED');
      }

      const newRawRefreshToken = generateOpaqueToken(48);
      const nextSession = await authRepository.createSession({
        userId: existingSession.userId,
        tokenFamilyId: existingSession.tokenFamilyId,
        refreshTokenHash: hashToken(newRawRefreshToken),
        parentSessionId: existingSession._id,
        userAgent: String(userAgent).slice(0, 512),
        ipAddress: String(ipAddress).slice(0, 64),
        expiresAt: getRefreshExpiryDate(),
      });

      const accessToken = signAccessToken({
        userId: user._id,
        sessionId: nextSession._id,
        isSuperAdmin: user.isSuperAdmin,
      });

      return {
        accessToken,
        refreshToken: newRawRefreshToken,
        sessionId: String(nextSession._id),
      };
    },

    async logout({ sessionId, userId }) {
      await authRepository.revokeSessionById(sessionId, userId, 'LOGOUT');
    },

    async forgotPassword({ email }) {
      const user = await userRepository.findByEmail(email);
      if (!user) {
        // Deliberately return silently to avoid leaking whether email is registered
        return;
      }

      const rawResetToken = generateOpaqueToken(32);
      await userRepository.updateById(user._id, {
        $set: {
          passwordResetTokenHash: hashToken(rawResetToken),
          passwordResetExpiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
        },
      });

      await mailer.sendPasswordReset({
        userId: user._id,
        email: user.email,
        name: user.name,
        token: rawResetToken,
      });
    },

    async resetPassword({ token, newPassword }) {
      const user = await userRepository.findByResetTokenHash(hashToken(token));
      if (!user) {
        throw new BadRequestError(
          'Password reset token is invalid or expired',
          'INVALID_RESET_TOKEN'
        );
      }

      const passwordHash = await hashPassword(newPassword);
      await userRepository.updateById(user._id, {
        $set: {
          passwordHash,
          passwordResetTokenHash: null,
          passwordResetExpiresAt: null,
        },
      });

      // Invalidate all active sessions so compromised devices lose access immediately
      await authRepository.revokeAllUserSessions(user._id, 'PASSWORD_RESET');
    },

    async listSessions({ userId, currentSessionId }) {
      const sessions = await authRepository.listActiveUserSessions(userId);
      return sessions.map((s) => ({
        ...s,
        isCurrent: String(s._id) === String(currentSessionId),
      }));
    },

    async revokeSession({ userId, sessionId }) {
      const revoked = await authRepository.revokeSessionById(sessionId, userId, 'USER_REVOKED');
      if (!revoked) {
        throw new NotFoundError('Active session not found', 'SESSION_NOT_FOUND');
      }
      return revoked;
    },
  };
}

export const authService = createAuthService();
