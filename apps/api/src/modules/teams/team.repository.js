import { createTenantRepository } from '../../core/database/TenantRepository.js';
import { TeamModel } from './team.model.js';

const teamTenantRepo = createTenantRepository(TeamModel);

export const teamRepository = {
  create(organizationId, data) {
    return teamTenantRepo.create(organizationId, data);
  },

  findById(organizationId, teamId, options = {}) {
    return teamTenantRepo.findById(organizationId, teamId, options);
  },

  list(organizationId, { memberId, search, skip = 0, limit = 20 } = {}) {
    const filter = {};
    if (memberId) filter.memberIds = memberId;
    if (search) {
      filter.name = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    }

    return teamTenantRepo.find(organizationId, filter, {
      populate: [
        { path: 'leadId', select: 'name email avatarUrl' },
        { path: 'memberIds', select: 'name email avatarUrl' },
      ],
      sort: { createdAt: -1 },
      skip,
      limit,
      lean: true,
    });
  },

  count(organizationId, { memberId, search } = {}) {
    const filter = {};
    if (memberId) filter.memberIds = memberId;
    if (search) {
      filter.name = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    }
    return teamTenantRepo.count(organizationId, filter);
  },

  findIdsByUser(organizationId, userId) {
    return teamTenantRepo
      .find(organizationId, { memberIds: userId }, { select: '_id', lean: true })
      .then((teams) => teams.map((t) => t._id));
  },

  findExistingByIds(organizationId, teamIds) {
    return teamTenantRepo.find(
      organizationId,
      { _id: { $in: teamIds } },
      { select: '_id', lean: true }
    );
  },

  updateById(organizationId, teamId, update) {
    return teamTenantRepo.findOneAndUpdate(organizationId, { _id: teamId }, update);
  },

  deleteById(organizationId, teamId) {
    return teamTenantRepo.deleteOne(organizationId, { _id: teamId });
  },
};
