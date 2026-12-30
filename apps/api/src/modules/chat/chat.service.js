import mongoose from 'mongoose';
import { runInTransaction } from '../../core/database/mongoose.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/AppError.js';
import { projectService } from '../projects/project.service.js';
import { PERMISSIONS } from '../tenants/permissions.js';
import { tenantService } from '../tenants/tenant.service.js';
import { chatRepository } from './chat.repository.js';

function maskDeletedMessage(msg) {
  const plain = typeof msg.toJSON === 'function' ? msg.toJSON() : { ...msg };
  if (plain.deletedAt) {
    plain.content = '[Message deleted]';
  }
  return plain;
}

export const chatService = {
  async assertChannelAccess({ organizationId, channelId, actorUserId, actorRole }) {
    const channel = await chatRepository.findChannelById(organizationId, channelId);
    if (!channel) {
      throw new NotFoundError('Channel not found', 'CHANNEL_NOT_FOUND');
    }

    if (channel.type === 'ORG_PUBLIC') {
      if (actorRole === 'GUEST') {
        throw new ForbiddenError('Guests cannot access public organization channels', 'CHANNEL_ACCESS_DENIED');
      }
      return channel;
    }

    if (channel.type === 'PROJECT') {
      await projectService.assertProjectAccess({
        organizationId,
        projectId: channel.projectId,
        actorUserId,
        actorRole,
      });
      return channel;
    }

    const isParticipant = (channel.participantIds || []).some(
      (id) => String(id?._id || id) === String(actorUserId)
    );
    if (!isParticipant) {
      throw new ForbiddenError('You are not a participant of this channel', 'CHANNEL_ACCESS_DENIED');
    }

    return channel;
  },

  async createChannel({
    organizationId,
    actorUserId,
    actorRole,
    permissions,
    type,
    name = null,
    description = '',
    projectId = null,
    participantIds = [],
  }) {
    if (type === 'ORG_PUBLIC') {
      if (!permissions?.has(PERMISSIONS.CHANNEL_CREATE_PUBLIC)) {
        throw new ForbiddenError(
          'Missing permission to create public channels',
          'INSUFFICIENT_PERMISSIONS'
        );
      }
      if (!name) {
        throw new BadRequestError('Public channel name is required', 'CHANNEL_NAME_REQUIRED');
      }

      return chatRepository.createChannel(organizationId, {
        type,
        name,
        description,
        createdBy: actorUserId,
      });
    }

    if (type === 'PROJECT') {
      if (!projectId) {
        throw new BadRequestError('projectId is required for project channels', 'PROJECT_ID_REQUIRED');
      }
      const project = await projectService.assertProjectAccess({
        organizationId,
        projectId,
        actorUserId,
        actorRole,
      });

      return chatRepository.createChannel(organizationId, {
        type,
        name: name || `${project.key.toLowerCase()}-discussion`,
        description,
        projectId,
        createdBy: actorUserId,
      });
    }

    if (type === 'DM') {
      const otherIds = [...new Set(participantIds.map(String))].filter(
        (id) => id !== String(actorUserId)
      );
      if (otherIds.length !== 1) {
        throw new BadRequestError(
          'Direct messages require exactly one other organization member',
          'INVALID_DM_PARTICIPANTS'
        );
      }

      const targetUserId = otherIds[0];
      await tenantService.assertUsersAreActiveMembers(organizationId, [targetUserId]);

      const pair = [String(actorUserId), String(targetUserId)].sort();
      const dmKey = `${pair[0]}:${pair[1]}`;

      const existing = await chatRepository.findChannelByDmKey(organizationId, dmKey);
      if (existing) {
        return existing;
      }

      try {
        const created = await chatRepository.createChannel(organizationId, {
          type: 'DM',
          participantIds: pair,
          dmKey,
          createdBy: actorUserId,
        });
        return created.populate({ path: 'participantIds', select: 'name email avatarUrl' });
      } catch (err) {
        if (err?.code === 11000) {
          return chatRepository.findChannelByDmKey(organizationId, dmKey);
        }
        throw err;
      }
    }

    // ORG_PRIVATE or GROUP_DM
    if (type === 'ORG_PRIVATE' && !name) {
      throw new BadRequestError('Private channel name is required', 'CHANNEL_NAME_REQUIRED');
    }

    const uniqueParticipants = [...new Set([String(actorUserId), ...participantIds.map(String)])];
    await tenantService.assertUsersAreActiveMembers(organizationId, uniqueParticipants);

    const created = await chatRepository.createChannel(organizationId, {
      type,
      name: name || null,
      description,
      participantIds: uniqueParticipants,
      createdBy: actorUserId,
    });
    return created.populate({ path: 'participantIds', select: 'name email avatarUrl' });
  },

  async listChannels({ organizationId, actorUserId, actorRole }) {
    if (actorRole === 'GUEST') {
      const { projects } = await projectService.listProjects({
        organizationId,
        actorUserId,
        actorRole,
        limit: 100,
      });
      const projectIds = projects.map((p) => p._id);

      return chatRepository.listChannels(organizationId, {
        $or: [
          { participantIds: actorUserId },
          ...(projectIds.length > 0 ? [{ type: 'PROJECT', projectId: { $in: projectIds } }] : []),
        ],
      });
    }

    const { projects } = await projectService.listProjects({
      organizationId,
      actorUserId,
      actorRole,
      limit: 100,
    });
    const projectIds = projects.map((p) => p._id);

    return chatRepository.listChannels(organizationId, {
      $or: [
        { type: 'ORG_PUBLIC' },
        { participantIds: actorUserId },
        ...(projectIds.length > 0 ? [{ type: 'PROJECT', projectId: { $in: projectIds } }] : []),
      ],
    });
  },

  async sendMessage({
    organizationId,
    channelId,
    actorUserId,
    actorRole,
    content,
    clientMessageId = null,
  }) {
    await this.assertChannelAccess({
      organizationId,
      channelId,
      actorUserId,
      actorRole,
    });

    if (clientMessageId) {
      const existing = await chatRepository.findMessageByClientMessageId(
        organizationId,
        channelId,
        clientMessageId
      );
      if (existing) {
        return { message: maskDeletedMessage(existing), idempotentReplay: true };
      }
    }

    try {
      const message = await runInTransaction(async (session) => {
        const created = await chatRepository.createMessage(
          organizationId,
          {
            channelId,
            senderId: actorUserId,
            clientMessageId: clientMessageId || null,
            content,
          },
          session
        );

        await chatRepository.updateChannel(
          organizationId,
          { _id: channelId },
          { $set: { lastMessageAt: created.createdAt } },
          { session }
        );

        return created.populate({ path: 'senderId', select: 'name email avatarUrl' });
      });

      return { message: maskDeletedMessage(message), idempotentReplay: false };
    } catch (err) {
      if (err?.code === 11000 && clientMessageId) {
        const existing = await chatRepository.findMessageByClientMessageId(
          organizationId,
          channelId,
          clientMessageId
        );
        if (existing) {
          return { message: maskDeletedMessage(existing), idempotentReplay: true };
        }
      }
      throw err;
    }
  },

  async listMessages({
    organizationId,
    channelId,
    actorUserId,
    actorRole,
    cursor = null,
    limit = 50,
  }) {
    await this.assertChannelAccess({
      organizationId,
      channelId,
      actorUserId,
      actorRole,
    });

    const rows = await chatRepository.listMessagesCursor(organizationId, channelId, {
      cursor,
      limit,
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? String(slice[slice.length - 1]._id) : null;

    // Return oldest -> newest within page for natural chat scroll rendering
    const messages = slice.reverse().map(maskDeletedMessage);

    return {
      messages,
      meta: {
        limit,
        hasMore,
        nextCursor,
      },
    };
  },

  async editMessage({
    organizationId,
    channelId,
    messageId,
    actorUserId,
    actorRole,
    content,
  }) {
    await this.assertChannelAccess({ organizationId, channelId, actorUserId, actorRole });

    const existing = await chatRepository.findMessageById(organizationId, messageId);
    if (!existing || String(existing.channelId) !== String(channelId) || existing.deletedAt) {
      throw new NotFoundError('Message not found', 'MESSAGE_NOT_FOUND');
    }

    if (String(existing.senderId) !== String(actorUserId)) {
      throw new ForbiddenError('Only the sender can edit this message', 'MESSAGE_EDIT_DENIED');
    }

    const updated = await chatRepository.updateMessage(
      organizationId,
      { _id: messageId },
      { $set: { content, editedAt: new Date() } }
    );

    return maskDeletedMessage(updated);
  },

  async deleteMessage({ organizationId, channelId, messageId, actorUserId, actorRole }) {
    await this.assertChannelAccess({ organizationId, channelId, actorUserId, actorRole });

    const existing = await chatRepository.findMessageById(organizationId, messageId);
    if (!existing || String(existing.channelId) !== String(channelId) || existing.deletedAt) {
      throw new NotFoundError('Message not found', 'MESSAGE_NOT_FOUND');
    }

    const isAdminOrOwner = actorRole === 'OWNER' || actorRole === 'ADMIN';
    if (!isAdminOrOwner && String(existing.senderId) !== String(actorUserId)) {
      throw new ForbiddenError('Only the sender or an admin can delete this message', 'MESSAGE_DELETE_DENIED');
    }

    const updated = await chatRepository.updateMessage(
      organizationId,
      { _id: messageId },
      { $set: { deletedAt: new Date(), content: '[Message deleted]' } }
    );

    return maskDeletedMessage(updated);
  },

  async toggleReaction({
    organizationId,
    channelId,
    messageId,
    actorUserId,
    actorRole,
    emoji,
  }) {
    await this.assertChannelAccess({ organizationId, channelId, actorUserId, actorRole });

    const existing = await chatRepository.findMessageById(organizationId, messageId);
    if (!existing || String(existing.channelId) !== String(channelId) || existing.deletedAt) {
      throw new NotFoundError('Message not found', 'MESSAGE_NOT_FOUND');
    }

    const userIdStr = String(actorUserId);
    const reactions = existing.reactions.map((r) => ({
      emoji: r.emoji,
      userIds: r.userIds.map(String),
    }));

    const target = reactions.find((r) => r.emoji === emoji);
    if (target) {
      if (target.userIds.includes(userIdStr)) {
        target.userIds = target.userIds.filter((id) => id !== userIdStr);
      } else {
        target.userIds.push(userIdStr);
      }
    } else {
      reactions.push({ emoji, userIds: [userIdStr] });
    }

    const cleanedReactions = reactions.filter((r) => r.userIds.length > 0);
    const updated = await chatRepository.updateMessage(
      organizationId,
      { _id: messageId },
      { $set: { reactions: cleanedReactions } }
    );

    return maskDeletedMessage(updated);
  },

  async markChannelRead({
    organizationId,
    channelId,
    actorUserId,
    actorRole,
    lastReadMessageId,
  }) {
    await this.assertChannelAccess({ organizationId, channelId, actorUserId, actorRole });

    const readAt = new Date();
    const userObjId = new mongoose.Types.ObjectId(String(actorUserId));
    const msgObjId = new mongoose.Types.ObjectId(String(lastReadMessageId));

    // Try updating existing cursor entry first; if absent, push new entry
    let updated = await chatRepository.updateChannel(
      organizationId,
      { _id: channelId, 'readCursors.userId': userObjId },
      {
        $set: {
          'readCursors.$.lastReadMessageId': msgObjId,
          'readCursors.$.readAt': readAt,
        },
      }
    );

    if (!updated) {
      updated = await chatRepository.updateChannel(
        organizationId,
        { _id: channelId },
        {
          $push: {
            readCursors: {
              userId: userObjId,
              lastReadMessageId: msgObjId,
              readAt,
            },
          },
        }
      );
    }

    return {
      channelId: String(channelId),
      userId: String(actorUserId),
      lastReadMessageId: String(lastReadMessageId),
      readAt,
    };
  },
};
