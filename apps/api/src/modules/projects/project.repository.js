import { createTenantRepository } from '../../core/database/TenantRepository.js';
import { ProjectModel } from './project.model.js';

const projectTenantRepo = createTenantRepository(ProjectModel);

export const projectRepository = {
  create(organizationId, data) {
    return projectTenantRepo.create(organizationId, data);
  },

  findById(organizationId, projectId, options = {}) {
    return projectTenantRepo.findById(organizationId, projectId, options);
  },

  list(organizationId, filter = {}, { skip = 0, limit = 20 } = {}) {
    return projectTenantRepo.find(organizationId, filter, {
      populate: [
        { path: 'managerId', select: 'name email avatarUrl' },
        { path: 'teamIds', select: 'name', match: { organizationId } },
      ],
      sort: { updatedAt: -1 },
      skip,
      limit,
      lean: true,
    });
  },

  count(organizationId, filter = {}) {
    return projectTenantRepo.count(organizationId, filter);
  },

  findOneAndUpdate(organizationId, filter, update, options = {}) {
    return projectTenantRepo.findOneAndUpdate(organizationId, filter, update, options);
  },

  incrementTaskSequence(organizationId, projectId, session) {
    return projectTenantRepo.findOneAndUpdate(
      organizationId,
      { _id: projectId },
      { $inc: { taskSequence: 1 } },
      { session }
    );
  },
};
