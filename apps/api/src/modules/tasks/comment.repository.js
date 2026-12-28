import { createTenantRepository } from '../../core/database/TenantRepository.js';
import { CommentModel } from './comment.model.js';

const commentTenantRepo = createTenantRepository(CommentModel);

export const commentRepository = {
  create(organizationId, data, session) {
    return commentTenantRepo.create(organizationId, data, session);
  },

  findById(organizationId, commentId) {
    return commentTenantRepo.findById(organizationId, commentId);
  },

  listByTask(organizationId, taskId, { skip = 0, limit = 50 } = {}) {
    return commentTenantRepo.find(
      organizationId,
      { taskId, deletedAt: null },
      {
        populate: [{ path: 'authorId', select: 'name email avatarUrl' }],
        sort: { createdAt: 1 },
        skip,
        limit,
        lean: true,
      }
    );
  },

  countByTask(organizationId, taskId) {
    return commentTenantRepo.count(organizationId, { taskId, deletedAt: null });
  },

  findOneAndUpdate(organizationId, filter, update, options = {}) {
    return commentTenantRepo.findOneAndUpdate(organizationId, filter, update, options);
  },

  deleteByTask(organizationId, taskId, session) {
    return CommentModel.deleteMany({ organizationId, taskId }, { session }).exec();
  },
};
