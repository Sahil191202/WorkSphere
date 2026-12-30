import { createTenantRepository } from '../../core/database/TenantRepository.js';
import { ChannelModel } from './channel.model.js';
import { MessageModel } from './message.model.js';

const channelTenantRepo = createTenantRepository(ChannelModel);
const messageTenantRepo = createTenantRepository(MessageModel);

export const chatRepository = {
  createChannel(organizationId, data) {
    return channelTenantRepo.create(organizationId, data);
  },

  findChannelById(organizationId, channelId, options = {}) {
    return channelTenantRepo.findById(organizationId, channelId, options);
  },

  findChannelByDmKey(organizationId, dmKey) {
    return channelTenantRepo.findOne(organizationId, { dmKey }, {
      populate: [{ path: 'participantIds', select: 'name email avatarUrl' }],
    });
  },

  listChannels(organizationId, filter = {}) {
    return channelTenantRepo.find(organizationId, filter, {
      populate: [{ path: 'participantIds', select: 'name email avatarUrl' }],
      sort: { lastMessageAt: -1, createdAt: 1 },
      lean: true,
    });
  },

  updateChannel(organizationId, filter, update, options = {}) {
    return channelTenantRepo.findOneAndUpdate(organizationId, filter, update, options);
  },

  // Message operations
  createMessage(organizationId, data, session) {
    return messageTenantRepo.create(organizationId, data, session);
  },

  findMessageByClientMessageId(organizationId, channelId, clientMessageId) {
    return messageTenantRepo.findOne(
      organizationId,
      { channelId, clientMessageId },
      { populate: [{ path: 'senderId', select: 'name email avatarUrl' }] }
    );
  },

  findMessageById(organizationId, messageId) {
    return messageTenantRepo.findById(organizationId, messageId);
  },

  listMessagesCursor(organizationId, channelId, { cursor = null, limit = 50 } = {}) {
    const filter = { channelId };
    if (cursor) {
      filter._id = { $lt: cursor };
    }

    return messageTenantRepo.find(organizationId, filter, {
      populate: [{ path: 'senderId', select: 'name email avatarUrl' }],
      sort: { _id: -1 },
      limit: limit + 1,
      lean: true,
    });
  },

  updateMessage(organizationId, filter, update, options = {}) {
    return messageTenantRepo.findOneAndUpdate(organizationId, filter, update, {
      populate: [{ path: 'senderId', select: 'name email avatarUrl' }],
      ...options,
    });
  },
};
