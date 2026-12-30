import { sendSuccess } from '../../core/utils/response.js';
import { chatService } from './chat.service.js';

export function channelRoomName(orgId, channelId) {
  return `org:${orgId}:channel:${channelId}`;
}

export const chatController = {
  async createChannel(req, res) {
    const channel = await chatService.createChannel({
      organizationId: req.tenant.organizationId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      permissions: req.tenant.permissions,
      ...req.validated.body,
    });
    sendSuccess(res, { statusCode: 201, data: { channel } });
  },

  async listChannels(req, res) {
    const channels = await chatService.listChannels({
      organizationId: req.tenant.organizationId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
    });
    sendSuccess(res, { data: { channels } });
  },

  async listMessages(req, res) {
    const { messages, meta } = await chatService.listMessages({
      organizationId: req.tenant.organizationId,
      channelId: req.validated.params.channelId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      ...req.validated.query,
    });
    sendSuccess(res, { data: { messages }, meta });
  },

  async sendMessage(req, res) {
    const { orgId, channelId } = req.validated.params;
    const { message, idempotentReplay } = await chatService.sendMessage({
      organizationId: orgId,
      channelId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      ...req.validated.body,
    });

    const io = req.app.get('io');
    if (io && !idempotentReplay) {
      io.to(channelRoomName(orgId, channelId)).emit('message:created', { message });
    }

    sendSuccess(res, {
      statusCode: idempotentReplay ? 200 : 201,
      data: { message, idempotentReplay },
    });
  },

  async editMessage(req, res) {
    const { orgId, channelId, messageId } = req.validated.params;
    const message = await chatService.editMessage({
      organizationId: orgId,
      channelId,
      messageId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      content: req.validated.body.content,
    });

    const io = req.app.get('io');
    if (io) {
      io.to(channelRoomName(orgId, channelId)).emit('message:updated', { message });
    }

    sendSuccess(res, { data: { message } });
  },

  async deleteMessage(req, res) {
    const { orgId, channelId, messageId } = req.validated.params;
    const message = await chatService.deleteMessage({
      organizationId: orgId,
      channelId,
      messageId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
    });

    const io = req.app.get('io');
    if (io) {
      io.to(channelRoomName(orgId, channelId)).emit('message:deleted', {
        channelId,
        messageId,
        message,
      });
    }

    sendSuccess(res, { data: { message } });
  },

  async toggleReaction(req, res) {
    const { orgId, channelId, messageId } = req.validated.params;
    const message = await chatService.toggleReaction({
      organizationId: orgId,
      channelId,
      messageId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      emoji: req.validated.body.emoji,
    });

    const io = req.app.get('io');
    if (io) {
      io.to(channelRoomName(orgId, channelId)).emit('reaction:updated', { message });
    }

    sendSuccess(res, { data: { message } });
  },

  async markRead(req, res) {
    const { orgId, channelId } = req.validated.params;
    const receipt = await chatService.markChannelRead({
      organizationId: orgId,
      channelId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      lastReadMessageId: req.validated.body.lastReadMessageId,
    });

    const io = req.app.get('io');
    if (io) {
      io.to(channelRoomName(orgId, channelId)).emit('read:updated', receipt);
    }

    sendSuccess(res, { data: { receipt } });
  },
};
