import mongoose from 'mongoose';
import { tenantIsolationPlugin } from '../../core/database/tenantPlugin.js';

export const TENANT_ROLES = [
  'OWNER',
  'ADMIN',
  'PROJECT_MANAGER',
  'TEAM_LEAD',
  'EMPLOYEE',
  'GUEST',
];

const membershipSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: TENANT_ROLES,
      required: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED', 'REMOVED'],
      default: 'ACTIVE',
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  }
);

membershipSchema.plugin(tenantIsolationPlugin);

membershipSchema.index({ organizationId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ userId: 1, status: 1 });
membershipSchema.index({ organizationId: 1, role: 1, status: 1 });

export const MembershipModel = mongoose.model('Membership', membershipSchema);
