import { createAdapter } from '@socket.io/redis-adapter';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { AppError, ForbiddenError } from '../core/errors/AppError.js';
import { logger } from '../core/logger/logger.js';
import { verifyAccessToken } from '../core/utils/crypto.js';
import { authRepository } from '../modules/auth/auth.repository.js';
import { channelRoomName } from '../modules/chat/chat.controller.js';
import { chatService } from '../modules/chat/chat.service.js';
import { createPresenceStore } from '../modules/chat/presenceStore.js';
import { getPermissionsForRole, PERMISSIONS } from '../modules/tenants/permissions.js';
import { tenantRepository } from '../modules/tenants/tenant.repository.js';

function respondAck(ack, result) {
  if (typeof ack === 'function') {
    ack(result);
  }
}

function ackError(ack, err) {
  if (err instanceof AppError) {
    respondAck(ack, { ok: false, error: { code: err.code, message: err.message } });
    return;
  }
  logger.error({ err }, 'Unhandled Socket.IO handler error');
  respondAck(ack, {
    ok: false,
    error: { code: 'INTERNAL_ERROR', message: 'Socket operation failed' },
  });
}

async function verifyOrgMembership(orgId, userId) {
  if (!orgId || !mongoose.Types.ObjectId.isValid(orgId)) {
    throw new ForbiddenError('Invalid organization ID', 'INVALID_ORG_ID');
  }
  const membership = await tenantRepository.findActiveMembership(orgId, userId);
  if (!membership) {
    throw new ForbiddenError('You do not have access to this organization', 'ORG_ACCESS_DENIED');
  }
  return {
    role: membership.role,
    permissions: getPermissionsForRole(membership.role),
  };
}

/**
 * Initializes the Socket.IO server with JWT + active Session handshake authentication,
 * optional Redis Pub/Sub adapter for horizontal scaling, and tenant-isolated rooms.
 */
export function initSocketServer(
  httpServer,
  { redisPubClient = null, redisSubClient = null, presenceRedisClient = null } = {}
) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.CORS_ORIGINS,
      credentials: true,
    },
  });

  if (redisPubClient && redisSubClient) {
    io.adapter(createAdapter(redisPubClient, redisSubClient));
    logger.info('Socket.IO Redis Pub/Sub adapter enabled');
  }

  const presenceStore = createPresenceStore({ redisClient: presenceRedisClient });

  // Handshake Authentication: verify Access JWT + active non-revoked Session
  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const rawToken =
        socket.handshake.auth?.token ||
        (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null);

      if (!rawToken) {
        return next(new Error('UNAUTHORIZED'));
      }

      const payload = verifyAccessToken(rawToken);
      const activeSession = await authRepository.findActiveSessionById(payload.sid);
      if (!activeSession || String(activeSession.userId) !== String(payload.sub)) {
        return next(new Error('SESSION_REVOKED'));
      }

      socket.data.userId = String(payload.sub);
      socket.data.sessionId = String(payload.sid);
      socket.data.joinedOrgs = new Set();
      return next();
    } catch (_err) {
      return next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId;

    socket.on('workspace:join', async ({ orgId } = {}, ack) => {
      try {
        await verifyOrgMembership(orgId, userId);

        const presenceRoom = `org:${orgId}:presence`;
        const userRoom = `org:${orgId}:user:${userId}`;
        await socket.join([presenceRoom, userRoom]);
        socket.data.joinedOrgs.add(String(orgId));

        const { becameOnline } = await presenceStore.addSocket({
          organizationId: orgId,
          userId,
          socketId: socket.id,
        });

        if (becameOnline) {
          socket.to(presenceRoom).emit('presence:update', {
            orgId: String(orgId),
            userId,
            status: 'online',
          });
        }

        const onlineUserIds = await presenceStore.listOnlineUserIds(orgId);
        respondAck(ack, { ok: true, data: { onlineUserIds } });
      } catch (err) {
        ackError(ack, err);
      }
    });

    socket.on('channel:join', async ({ orgId, channelId } = {}, ack) => {
      try {
        const { role } = await verifyOrgMembership(orgId, userId);
        await chatService.assertChannelAccess({
          organizationId: orgId,
          channelId,
          actorUserId: userId,
          actorRole: role,
        });

        const room = channelRoomName(orgId, channelId);
        await socket.join(room);
        respondAck(ack, { ok: true, data: { room } });
      } catch (err) {
        ackError(ack, err);
      }
    });

    socket.on('channel:leave', async ({ orgId, channelId } = {}, ack) => {
      if (orgId && channelId) {
        await socket.leave(channelRoomName(orgId, channelId));
      }
      respondAck(ack, { ok: true });
    });

    socket.on('message:send', async ({ orgId, channelId, clientMessageId, content } = {}, ack) => {
      try {
        const { role, permissions } = await verifyOrgMembership(orgId, userId);
        if (!permissions.has(PERMISSIONS.MESSAGE_SEND)) {
          throw new ForbiddenError('Missing permission to send messages', 'INSUFFICIENT_PERMISSIONS');
        }
        if (!content || typeof content !== 'string' || !content.trim()) {
          throw new ForbiddenError('Message content cannot be empty', 'INVALID_MESSAGE');
        }

        const { message, idempotentReplay } = await chatService.sendMessage({
          organizationId: orgId,
          channelId,
          actorUserId: userId,
          actorRole: role,
          content: content.trim(),
          clientMessageId: clientMessageId || null,
        });

        if (!idempotentReplay) {
          io.to(channelRoomName(orgId, channelId)).emit('message:created', { message });
        }

        respondAck(ack, { ok: true, data: { message, idempotentReplay } });
      } catch (err) {
        ackError(ack, err);
      }
    });

    socket.on('message:edit', async ({ orgId, channelId, messageId, content } = {}, ack) => {
      try {
        const { role } = await verifyOrgMembership(orgId, userId);
        const message = await chatService.editMessage({
          organizationId: orgId,
          channelId,
          messageId,
          actorUserId: userId,
          actorRole: role,
          content: String(content || '').trim(),
        });

        io.to(channelRoomName(orgId, channelId)).emit('message:updated', { message });
        respondAck(ack, { ok: true, data: { message } });
      } catch (err) {
        ackError(ack, err);
      }
    });

    socket.on('message:delete', async ({ orgId, channelId, messageId } = {}, ack) => {
      try {
        const { role } = await verifyOrgMembership(orgId, userId);
        const message = await chatService.deleteMessage({
          organizationId: orgId,
          channelId,
          messageId,
          actorUserId: userId,
          actorRole: role,
        });

        io.to(channelRoomName(orgId, channelId)).emit('message:deleted', {
          channelId,
          messageId,
          message,
        });
        respondAck(ack, { ok: true, data: { message } });
      } catch (err) {
        ackError(ack, err);
      }
    });

    socket.on('message:react', async ({ orgId, channelId, messageId, emoji } = {}, ack) => {
      try {
        const { role } = await verifyOrgMembership(orgId, userId);
        const message = await chatService.toggleReaction({
          organizationId: orgId,
          channelId,
          messageId,
          actorUserId: userId,
          actorRole: role,
          emoji: String(emoji || '').trim(),
        });

        io.to(channelRoomName(orgId, channelId)).emit('reaction:updated', { message });
        respondAck(ack, { ok: true, data: { message } });
      } catch (err) {
        ackError(ack, err);
      }
    });

    socket.on('message:typing', ({ orgId, channelId, isTyping } = {}) => {
      if (!orgId || !channelId) return;
      const room = channelRoomName(orgId, channelId);
      // Only broadcast typing if this socket is already authorized & joined in the room
      if (!socket.rooms.has(room)) return;

      socket.to(room).emit('typing:update', {
        channelId: String(channelId),
        userId,
        isTyping: Boolean(isTyping),
      });
    });

    socket.on('channel:read', async ({ orgId, channelId, lastReadMessageId } = {}, ack) => {
      try {
        const { role } = await verifyOrgMembership(orgId, userId);
        const receipt = await chatService.markChannelRead({
          organizationId: orgId,
          channelId,
          actorUserId: userId,
          actorRole: role,
          lastReadMessageId,
        });

        io.to(channelRoomName(orgId, channelId)).emit('read:updated', receipt);
        respondAck(ack, { ok: true, data: { receipt } });
      } catch (err) {
        ackError(ack, err);
      }
    });

    socket.on('disconnect', async () => {
      for (const orgId of socket.data.joinedOrgs || []) {
        try {
          const { becameOffline } = await presenceStore.removeSocket({
            organizationId: orgId,
            userId,
            socketId: socket.id,
          });
          if (becameOffline) {
            io.to(`org:${orgId}:presence`).emit('presence:update', {
              orgId,
              userId,
              status: 'offline',
            });
          }
        } catch (err) {
          logger.error({ err, orgId, userId }, 'Error clearing presence on socket disconnect');
        }
      }
    });
  });

  return io;
}
