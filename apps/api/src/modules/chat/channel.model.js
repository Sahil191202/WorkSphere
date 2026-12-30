import mongoose from 'mongoose';
import { tenantIsolationPlugin } from '../../core/database/tenantPlugin.js';

export const CHANNEL_TYPES = ['ORG_PUBLIC', 'ORG_PRIVATE', 'PROJECT', 'DM', 'GROUP_DM'];

const readCursorSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    lastReadMessageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    readAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const channelSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: CHANNEL_TYPES,
      required: true,
    },
    name: {
      type: String,
      trim: true,
      maxlength: 80,
      default: null,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      default: null,
    },
    participantIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'User',
      default: [],
    },
    dmKey: {
      type: String,
      default: null,
    },
    readCursors: {
      type: [readCursorSchema],
      default: [],
    },
    lastMessageAt: {
      type: Date,
      default: null,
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

channelSchema.plugin(tenantIsolationPlugin);

channelSchema.index(
  { organizationId: 1, dmKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dmKey: { $type: 'string' } },
  }
);
channelSchema.index({ organizationId: 1, participantIds: 1, lastMessageAt: -1 });
channelSchema.index(
  { organizationId: 1, projectId: 1 },
  { partialFilterExpression: { projectId: { $type: 'objectId' } } }
);
channelSchema.index({ organizationId: 1, type: 1, createdAt: 1 });

export const ChannelModel = mongoose.model('Channel', channelSchema);
