import mongoose from 'mongoose';
import { tenantIsolationPlugin } from '../../core/database/tenantPlugin.js';

export const INVITABLE_ROLES = ['ADMIN', 'PROJECT_MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'GUEST'];

const invitationSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    role: {
      type: String,
      enum: INVITABLE_ROLES,
      required: true,
    },
    projectIds: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED'],
      default: 'PENDING',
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
        delete ret.tokenHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

invitationSchema.plugin(tenantIsolationPlugin);

invitationSchema.index({ organizationId: 1, email: 1, status: 1 });
invitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const InvitationModel = mongoose.model('Invitation', invitationSchema);
