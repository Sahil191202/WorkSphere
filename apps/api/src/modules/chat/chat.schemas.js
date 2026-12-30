import { z } from 'zod';
import { CHANNEL_TYPES } from './channel.model.js';

const objectIdString = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid ID format');

export const channelIdParamSchema = {
  params: z.object({
    orgId: objectIdString,
    channelId: objectIdString,
  }),
};

export const messageIdParamSchema = {
  params: z.object({
    orgId: objectIdString,
    channelId: objectIdString,
    messageId: objectIdString,
  }),
};

export const createChannelSchema = {
  body: z.object({
    type: z.enum(CHANNEL_TYPES),
    name: z.string().trim().min(2).max(80).nullable().optional(),
    description: z.string().trim().max(300).optional().default(''),
    projectId: objectIdString.nullable().optional(),
    participantIds: z.array(objectIdString).max(100).optional().default([]),
  }),
};

export const listMessagesSchema = {
  params: channelIdParamSchema.params,
  query: z.object({
    cursor: objectIdString.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }),
};

export const sendMessageSchema = {
  params: channelIdParamSchema.params,
  body: z.object({
    content: z.string().trim().min(1).max(4000),
    clientMessageId: z.string().trim().min(8).max(128).optional(),
  }),
};

export const editMessageSchema = {
  params: messageIdParamSchema.params,
  body: z.object({
    content: z.string().trim().min(1).max(4000),
  }),
};

export const reactMessageSchema = {
  params: messageIdParamSchema.params,
  body: z.object({
    emoji: z.string().trim().min(1).max(16),
  }),
};

export const markReadSchema = {
  params: channelIdParamSchema.params,
  body: z.object({
    lastReadMessageId: objectIdString,
  }),
};
