import mongoose from 'mongoose';
import { tenantIsolationPlugin } from '../../core/database/tenantPlugin.js';

export const PROJECT_VISIBILITIES = ['PUBLIC', 'PRIVATE'];
export const PROJECT_STATUSES = ['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED'];
export const PROJECT_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

const projectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    key: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z0-9]{2,10}$/,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    visibility: {
      type: String,
      enum: PROJECT_VISIBILITIES,
      default: 'PUBLIC',
    },
    status: {
      type: String,
      enum: PROJECT_STATUSES,
      default: 'ACTIVE',
    },
    priority: {
      type: String,
      enum: PROJECT_PRIORITIES,
      default: 'MEDIUM',
    },
    managerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    teamIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'Team',
      default: [],
    },
    memberIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'User',
      default: [],
    },
    deadline: {
      type: Date,
      default: null,
    },
    taskSequence: {
      type: Number,
      default: 0,
      min: 0,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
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

projectSchema.plugin(tenantIsolationPlugin);

projectSchema.index({ organizationId: 1, key: 1 }, { unique: true });
projectSchema.index({ organizationId: 1, status: 1, updatedAt: -1 });
projectSchema.index({ organizationId: 1, memberIds: 1 });
projectSchema.index({ organizationId: 1, teamIds: 1 });
projectSchema.index({ name: 'text', description: 'text', key: 'text' });

export const ProjectModel = mongoose.model('Project', projectSchema);
