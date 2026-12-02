import mongoose from 'mongoose';

const sessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tokenFamilyId: {
      type: String,
      required: true,
      index: true,
    },
    refreshTokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    parentSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Session',
      default: null,
    },
    userAgent: {
      type: String,
      default: 'unknown',
      maxlength: 512,
    },
    ipAddress: {
      type: String,
      default: 'unknown',
      maxlength: 64,
    },
    isRevoked: {
      type: Boolean,
      default: false,
    },
    revokedReason: {
      type: String,
      enum: ['ROTATED', 'LOGOUT', 'USER_REVOKED', 'PASSWORD_RESET', 'TOKEN_REUSE_DETECTED', null],
      default: null,
    },
    rotatedAt: {
      type: Date,
      default: null,
    },
    lastUsedAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.refreshTokenHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

sessionSchema.index({ userId: 1, isRevoked: 1, expiresAt: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel = mongoose.model('Session', sessionSchema);
