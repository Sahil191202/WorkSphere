import { createTenantRepository } from '../../core/database/TenantRepository.js';
import { TaskModel } from './task.model.js';

const taskTenantRepo = createTenantRepository(TaskModel);

export const taskRepository = {
  create(organizationId, data, session) {
    return taskTenantRepo.create(organizationId, data, session);
  },

  findById(organizationId, taskId, options = {}) {
    return taskTenantRepo.findById(organizationId, taskId, options);
  },

  findByIdempotencyKey(organizationId, projectId, idempotencyKey, session) {
    return taskTenantRepo.findOne(
      organizationId,
      { projectId, idempotencyKey },
      { session }
    );
  },

  findByIds(organizationId, taskIds, session) {
    return taskTenantRepo.find(
      organizationId,
      { _id: { $in: taskIds } },
      { session }
    );
  },

  list(organizationId, filter = {}, { skip = 0, limit = 50, sort = { status: 1, order: 1, createdAt: -1 } } = {}) {
    return taskTenantRepo.find(organizationId, filter, {
      populate: [
        { path: 'assigneeIds', select: 'name email avatarUrl' },
        { path: 'reporterId', select: 'name email avatarUrl' },
      ],
      sort,
      skip,
      limit,
      lean: true,
    });
  },

  count(organizationId, filter = {}) {
    return taskTenantRepo.count(organizationId, filter);
  },

  findSubtasks(organizationId, parentTaskId) {
    return taskTenantRepo.find(
      organizationId,
      { parentTaskId },
      {
        populate: [{ path: 'assigneeIds', select: 'name email avatarUrl' }],
        sort: { order: 1, createdAt: 1 },
        lean: true,
      }
    );
  },

  findOneAndUpdate(organizationId, filter, update, options = {}) {
    return taskTenantRepo.findOneAndUpdate(organizationId, filter, update, options);
  },

  deleteOne(organizationId, filter, options = {}) {
    return taskTenantRepo.deleteOne(organizationId, filter, options);
  },

  deleteSubtasks(organizationId, parentTaskId, session) {
    return TaskModel.deleteMany({ organizationId, parentTaskId }, { session }).exec();
  },
};
