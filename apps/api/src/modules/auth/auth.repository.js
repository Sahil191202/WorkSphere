import { SessionModel } from './session.model.js';

export const authRepository = {
  createSession(data) {
    return SessionModel.create(data);
  },

  findSessionByTokenHash(refreshTokenHash) {
    return SessionModel.findOne({ refreshTokenHash }).exec();
  },

  findActiveSessionById(sessionId) {
    return SessionModel.findOne({
      _id: sessionId,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    }).exec();
  },

  /**
   * Atomically marks a refresh token session as rotated so concurrent refresh
   * requests with the same token cannot both mint successor tokens.
   */
  consumeSessionForRotation(sessionId) {
    return SessionModel.findOneAndUpdate(
      {
        _id: sessionId,
        isRevoked: false,
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          isRevoked: true,
          revokedReason: 'ROTATED',
          rotatedAt: new Date(),
        },
      },
      { new: true }
    ).exec();
  },

  revokeTokenFamily(tokenFamilyId, reason = 'TOKEN_REUSE_DETECTED') {
    return SessionModel.updateMany(
      { tokenFamilyId, isRevoked: false },
      {
        $set: {
          isRevoked: true,
          revokedReason: reason,
        },
      }
    ).exec();
  },

  revokeSessionById(sessionId, userId, reason = 'LOGOUT') {
    return SessionModel.findOneAndUpdate(
      { _id: sessionId, userId, isRevoked: false },
      { $set: { isRevoked: true, revokedReason: reason } },
      { new: true }
    ).exec();
  },

  revokeAllUserSessions(userId, reason = 'PASSWORD_RESET') {
    return SessionModel.updateMany(
      { userId, isRevoked: false },
      { $set: { isRevoked: true, revokedReason: reason } }
    ).exec();
  },

  listActiveUserSessions(userId) {
    return SessionModel.find({
      userId,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    })
      .sort({ lastUsedAt: -1 })
      .select('_id userAgent ipAddress lastUsedAt createdAt expiresAt')
      .lean()
      .exec();
  },
};
