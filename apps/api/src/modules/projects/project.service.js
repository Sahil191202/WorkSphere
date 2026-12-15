import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { teamService } from '../teams/team.service.js';
import { tenantService } from '../tenants/tenant.service.js';
import { projectRepository } from './project.repository.js';

const ORG_WIDE_PROJECT_ROLES = new Set(['OWNER', 'ADMIN', 'PROJECT_MANAGER']);

function isExplicitProjectMember(project, actorUserId, userTeamIds = []) {
  const userIdStr = String(actorUserId);
  if (project.managerId && String(project.managerId?._id || project.managerId) === userIdStr) {
    return true;
  }
  if ((project.memberIds || []).some((id) => String(id?._id || id) === userIdStr)) {
    return true;
  }
  const userTeamSet = new Set(userTeamIds.map(String));
  return (project.teamIds || []).some((tid) => userTeamSet.has(String(tid?._id || tid)));
}

function canReadProject(project, { actorUserId, actorRole, userTeamIds }) {
  if (ORG_WIDE_PROJECT_ROLES.has(actorRole)) {
    return true;
  }
  if (actorRole === 'GUEST') {
    const userIdStr = String(actorUserId);
    return (
      (project.memberIds || []).some((id) => String(id?._id || id) === userIdStr) ||
      (project.managerId && String(project.managerId?._id || project.managerId) === userIdStr)
    );
  }
  if (project.visibility === 'PUBLIC') {
    return true;
  }
  return isExplicitProjectMember(project, actorUserId, userTeamIds);
}

function assertCanManageProject(project, { actorUserId, actorRole }) {
  if (actorRole === 'OWNER' || actorRole === 'ADMIN') {
    return;
  }
  const userIdStr = String(actorUserId);
  const isAssignedManager =
    (project.managerId && String(project.managerId) === userIdStr) ||
    String(project.createdBy) === userIdStr ||
    (project.memberIds || []).some((id) => String(id) === userIdStr);

  if (!isAssignedManager) {
    throw new ForbiddenError(
      'You can only manage projects assigned to you',
      'PROJECT_MANAGE_DENIED'
    );
  }
}

export const projectService = {
  async createProject({
    organizationId,
    createdBy,
    name,
    key,
    description,
    visibility,
    status,
    priority,
    managerId,
    teamIds = [],
    memberIds = [],
    deadline = null,
  }) {
    const effectiveManagerId = managerId === undefined ? createdBy : managerId;
    const usersToValidate = [...memberIds];
    if (effectiveManagerId) usersToValidate.push(effectiveManagerId);

    await Promise.all([
      tenantService.assertUsersAreActiveMembers(organizationId, usersToValidate),
      teamService.assertTeamsExistInOrg(organizationId, teamIds),
    ]);

    const uniqueMembers = [...new Set(usersToValidate.map(String))];
    const uniqueTeams = [...new Set(teamIds.map(String))];

    return projectRepository.create(organizationId, {
      name,
      key,
      description,
      visibility,
      status,
      priority,
      managerId: effectiveManagerId,
      teamIds: uniqueTeams,
      memberIds: uniqueMembers,
      deadline,
      createdBy,
    });
  },

  async listProjects({
    organizationId,
    actorUserId,
    actorRole,
    page = 1,
    limit = 20,
    status,
    priority,
    visibility,
    search,
  }) {
    const baseFilter = {};
    if (status) baseFilter.status = status;
    if (priority) baseFilter.priority = priority;
    if (visibility) baseFilter.visibility = visibility;

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      baseFilter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { key: { $regex: escaped, $options: 'i' } },
      ];
    }

    let visibilityFilter = {};
    if (actorRole === 'GUEST') {
      visibilityFilter = {
        $or: [{ memberIds: actorUserId }, { managerId: actorUserId }],
      };
    } else if (!ORG_WIDE_PROJECT_ROLES.has(actorRole)) {
      const userTeamIds = await teamService.getUserTeamIds(organizationId, actorUserId);
      visibilityFilter = {
        $or: [
          { visibility: 'PUBLIC' },
          { memberIds: actorUserId },
          { managerId: actorUserId },
          ...(userTeamIds.length > 0 ? [{ teamIds: { $in: userTeamIds } }] : []),
        ],
      };
    }

    const finalFilter =
      Object.keys(visibilityFilter).length > 0
        ? { $and: [baseFilter, visibilityFilter] }
        : baseFilter;

    const skip = (page - 1) * limit;
    const [projects, total] = await Promise.all([
      projectRepository.list(organizationId, finalFilter, { skip, limit }),
      projectRepository.count(organizationId, finalFilter),
    ]);

    return { projects, meta: { page, limit, total } };
  },

  async getProjectById({ organizationId, projectId, actorUserId, actorRole }) {
    const project = await projectRepository.findById(organizationId, projectId, {
      populate: [
        { path: 'managerId', select: 'name email avatarUrl' },
        { path: 'teamIds', select: 'name', match: { organizationId } },
        { path: 'memberIds', select: 'name email avatarUrl' },
      ],
    });
    if (!project) {
      throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
    }

    const userTeamIds =
      actorRole === 'EMPLOYEE' || actorRole === 'TEAM_LEAD'
        ? await teamService.getUserTeamIds(organizationId, actorUserId)
        : [];

    if (!canReadProject(project, { actorUserId, actorRole, userTeamIds })) {
      throw new ForbiddenError('You do not have access to this project', 'PROJECT_ACCESS_DENIED');
    }

    return project;
  },

  /**
   * Reusable cross-module guard for Tasks/Comments/Chat to verify project existence
   * and caller read access inside the verified organization.
   */
  async assertProjectAccess({ organizationId, projectId, actorUserId, actorRole }) {
    const project = await projectRepository.findById(organizationId, projectId);
    if (!project) {
      throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
    }

    const userTeamIds =
      actorRole === 'EMPLOYEE' || actorRole === 'TEAM_LEAD'
        ? await teamService.getUserTeamIds(organizationId, actorUserId)
        : [];

    if (!canReadProject(project, { actorUserId, actorRole, userTeamIds })) {
      throw new ForbiddenError('You do not have access to this project', 'PROJECT_ACCESS_DENIED');
    }

    return project;
  },

  async updateProject({ organizationId, projectId, actorUserId, actorRole, updates }) {
    const existing = await projectRepository.findById(organizationId, projectId);
    if (!existing) {
      throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
    }

    assertCanManageProject(existing, { actorUserId, actorRole });

    if (updates.managerId) {
      await tenantService.assertUsersAreActiveMembers(organizationId, [updates.managerId]);
    }

    const setPayload = {};
    for (const field of ['name', 'description', 'visibility', 'status', 'priority', 'managerId', 'deadline']) {
      if (updates[field] !== undefined) {
        setPayload[field] = updates[field];
      }
    }

    const filter = { _id: projectId };
    if (updates.version !== undefined) {
      filter.version = updates.version;
    }

    const updated = await projectRepository.findOneAndUpdate(organizationId, filter, {
      $set: setPayload,
      $inc: { version: 1 },
    });

    if (!updated) {
      const latest = await projectRepository.findById(organizationId, projectId);
      throw new ConflictError(
        'Project was modified by another user. Refresh and retry.',
        'CONFLICT_STALE_VERSION',
        { currentVersion: latest?.version }
      );
    }

    return updated;
  },

  async manageMembers({
    organizationId,
    projectId,
    actorUserId,
    actorRole,
    addMemberIds = [],
    removeMemberIds = [],
    addTeamIds = [],
    removeTeamIds = [],
  }) {
    const project = await projectRepository.findById(organizationId, projectId);
    if (!project) {
      throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
    }

    assertCanManageProject(project, { actorUserId, actorRole });

    await Promise.all([
      tenantService.assertUsersAreActiveMembers(organizationId, addMemberIds),
      teamService.assertTeamsExistInOrg(organizationId, addTeamIds),
    ]);

    const removeMemberSet = new Set(removeMemberIds.map(String));
    const nextMembers = new Set(
      project.memberIds.map(String).filter((id) => !removeMemberSet.has(id))
    );
    for (const id of addMemberIds) nextMembers.add(String(id));

    const removeTeamSet = new Set(removeTeamIds.map(String));
    const nextTeams = new Set(
      project.teamIds.map(String).filter((id) => !removeTeamSet.has(id))
    );
    for (const id of addTeamIds) nextTeams.add(String(id));

    return projectRepository.findOneAndUpdate(
      organizationId,
      { _id: projectId },
      {
        $set: {
          memberIds: [...nextMembers],
          teamIds: [...nextTeams],
        },
        $inc: { version: 1 },
      }
    );
  },

  async archiveProject({ organizationId, projectId, actorUserId, actorRole }) {
    const project = await projectRepository.findById(organizationId, projectId);
    if (!project) {
      throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
    }

    assertCanManageProject(project, { actorUserId, actorRole });

    return projectRepository.findOneAndUpdate(
      organizationId,
      { _id: projectId },
      { $set: { status: 'ARCHIVED' }, $inc: { version: 1 } }
    );
  },

  async allocateNextTaskKey(organizationId, projectId, session) {
    const updated = await projectRepository.incrementTaskSequence(
      organizationId,
      projectId,
      session
    );
    if (!updated) {
      throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
    }
    return `${updated.key}-${updated.taskSequence}`;
  },
};
