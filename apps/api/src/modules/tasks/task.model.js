import mongoose from 'mongoose';
import { tenantIsolationPlugin } from '../../core/database/tenantPlugin.js';

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];
export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

const taskSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
    },
    taskKey: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    parentTaskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      default: null,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 10000,
      default: '',
    },
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: 'TODO',
    },
    priority: {
      type: String,
      enum: TASK_PRIORITIES,
      default: 'MEDIUM',
    },
    order: {
      type: Number,
      default: 1000,
    },
    assigneeIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'User',
      default: [],
    },
    reporterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    labels: {
      type: [String],
      default: [],
    },
    dueDate: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    commentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    attachmentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    idempotencyKey: {
      type: String,
      default: null,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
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

taskSchema.plugin(tenantIsolationPlugin);

taskSchema.index({ organizationId: 1, taskKey: 1 }, { unique: true });
taskSchema.index(
  { organizationId: 1, projectId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);
taskSchema.index({ organizationId: 1, projectId: 1, status: 1, order: 1 });
taskSchema.index({ organizationId: 1, assigneeIds: 1, status: 1, dueDate: 1 });
taskSchema.index(
  { organizationId: 1, parentTaskId: 1 },
  { partialFilterExpression: { parentTaskId: { $type: 'objectId' } } }
);
taskSchema.index(
  { organizationId: 1, dueDate: 1 },
  {
    partialFilterExpression: {
      dueDate: { $type: 'date' },
      status: { $in: ['TODO', 'IN_PROGRESS', 'IN_REVIEW'] },
    },
  }
);
taskSchema.index({ title: 'text', description: 'text', taskKey: 'text' });

export const TaskModel = mongoose.model('Task', taskSchema);
