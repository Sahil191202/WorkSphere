import { Router } from 'express';
import { authenticate } from '../../core/middleware/authenticate.js';
import { requirePermission } from '../../core/middleware/requirePermission.js';
import { tenantContext } from '../../core/middleware/tenantContext.js';
import { validate } from '../../core/middleware/validate.js';
import { PERMISSIONS } from '../tenants/permissions.js';
import { chatController } from './chat.controller.js';
import {
  channelIdParamSchema,
  createChannelSchema,
  editMessageSchema,
  listMessagesSchema,
  markReadSchema,
  messageIdParamSchema,
  reactMessageSchema,
  sendMessageSchema,
} from './chat.schemas.js';

export function createChatRouter() {
  const router = Router({ mergeParams: true });

  router.use(authenticate, tenantContext);

  router.get('/', chatController.listChannels);
  router.post('/', validate(createChannelSchema), chatController.createChannel);

  router.get(
    '/:channelId/messages',
    validate(listMessagesSchema),
    chatController.listMessages
  );
  router.post(
    '/:channelId/messages',
    requirePermission(PERMISSIONS.MESSAGE_SEND),
    validate(sendMessageSchema),
    chatController.sendMessage
  );
  router.patch(
    '/:channelId/messages/:messageId',
    requirePermission(PERMISSIONS.MESSAGE_SEND),
    validate(editMessageSchema),
    chatController.editMessage
  );
  router.delete(
    '/:channelId/messages/:messageId',
    requirePermission(PERMISSIONS.MESSAGE_SEND),
    validate(messageIdParamSchema),
    chatController.deleteMessage
  );
  router.post(
    '/:channelId/messages/:messageId/reactions',
    requirePermission(PERMISSIONS.MESSAGE_SEND),
    validate(reactMessageSchema),
    chatController.toggleReaction
  );
  router.post(
    '/:channelId/read',
    validate(markReadSchema),
    chatController.markRead
  );

  return router;
}
