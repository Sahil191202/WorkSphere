import { BadRequestError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { tenantService } from '../tenants/tenant.service.js';
import { teamRepository } from './team.repository.js';

function assertCanManageTeam(team, actorUserId, actorRole) {
  if (actorRole === 'TEAM_LEAD' && String(team.leadId) !== String(actorUserId)) {
    throw new ForbiddenError('Team Leads can only manage their own assigned team', 'TEAM_SCOPE_DENIED');
  }
}

export const teamService = {
  async createTeam({ organizationId, createdBy, name, description, leadId, memberIds = [] }) {
    const usersToValidate = [...memberIds];
    if (leadId) usersToValidate.push(leadId);

    await tenantService.assertUsersAreActiveMembers(organizationId, usersToValidate);

    const uniqueMembers = [...new Set(usersToValidate.map(String))];
    return teamRepository.create(organizationId, {
      name,
      description,
      leadId: leadId || null,
      memberIds: uniqueMembers,
      createdBy,
    });
  },

  async listTeams({ organizationId, page = 1, limit = 20, memberId, search }) {
    const skip = (page - 1) * limit;
    const [teams, total] = await Promise.all([
      teamRepository.list(organizationId, { memberId, search, skip, limit }),
      teamRepository.count(organizationId, { memberId, search }),
    ]);

    return { teams, meta: { page, limit, total } };
  },

  async getTeamById({ organizationId, teamId }) {
    const team = await teamRepository.findById(organizationId, teamId, {
      populate: [
        { path: 'leadId', select: 'name email avatarUrl' },
        { path: 'memberIds', select: 'name email avatarUrl' },
      ],
    });
    if (!team) {
      throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
    }
    return team;
  },

  async updateTeam({ organizationId, teamId, actorUserId, actorRole, updates }) {
    const team = await teamRepository.findById(organizationId, teamId);
    if (!team) {
      throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
    }

    assertCanManageTeam(team, actorUserId, actorRole);

    const setPayload = {};
    if (updates.name !== undefined) setPayload.name = updates.name;
    if (updates.description !== undefined) setPayload.description = updates.description;

    return teamRepository.updateById(organizationId, teamId, { $set: setPayload });
  },

  async manageMembers({
    organizationId,
    teamId,
    actorUserId,
    actorRole,
    leadId,
    addMemberIds = [],
    removeMemberIds = [],
  }) {
    const team = await teamRepository.findById(organizationId, teamId);
    if (!team) {
      throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
    }

    assertCanManageTeam(team, actorUserId, actorRole);

    const toValidate = [...addMemberIds];
    if (leadId) toValidate.push(leadId);
    await tenantService.assertUsersAreActiveMembers(organizationId, toValidate);

    const removeSet = new Set(removeMemberIds.map(String));
    const nextMembers = new Set(team.memberIds.map(String).filter((id) => !removeSet.has(id)));
    for (const id of addMemberIds) nextMembers.add(String(id));

    let nextLeadId = team.leadId ? String(team.leadId) : null;
    if (leadId !== undefined) {
      nextLeadId = leadId ? String(leadId) : null;
      if (nextLeadId) nextMembers.add(nextLeadId);
    }

    return teamRepository.updateById(organizationId, teamId, {
      $set: {
        leadId: nextLeadId,
        memberIds: [...nextMembers],
      },
    });
  },

  async deleteTeam({ organizationId, teamId }) {
    const result = await teamRepository.deleteById(organizationId, teamId);
    if (result.deletedCount === 0) {
      throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
    }
  },

  async assertTeamsExistInOrg(organizationId, teamIds = []) {
    const uniqueIds = [...new Set(teamIds.map(String))];
    if (uniqueIds.length === 0) return;

    const existing = await teamRepository.findExistingByIds(organizationId, uniqueIds);
    if (existing.length !== uniqueIds.length) {
      const foundSet = new Set(existing.map((t) => String(t._id)));
      const invalidTeamIds = uniqueIds.filter((id) => !foundSet.has(id));
      throw new BadRequestError(
        'One or more teams do not belong to this organization',
        'INVALID_ORG_TEAMS',
        { invalidTeamIds }
      );
    }
  },

  getUserTeamIds(organizationId, userId) {
    return teamRepository.findIdsByUser(organizationId, userId);
  },
};
