import { sendSuccess } from '../../core/utils/response.js';
import { teamService } from './team.service.js';

export const teamController = {
  async createTeam(req, res) {
    const team = await teamService.createTeam({
      organizationId: req.tenant.organizationId,
      createdBy: req.user.id,
      ...req.validated.body,
    });
    sendSuccess(res, { statusCode: 201, data: { team } });
  },

  async listTeams(req, res) {
    const { teams, meta } = await teamService.listTeams({
      organizationId: req.tenant.organizationId,
      ...req.validated.query,
    });
    sendSuccess(res, { data: { teams }, meta });
  },

  async getTeam(req, res) {
    const team = await teamService.getTeamById({
      organizationId: req.tenant.organizationId,
      teamId: req.validated.params.teamId,
    });
    sendSuccess(res, { data: { team } });
  },

  async updateTeam(req, res) {
    const team = await teamService.updateTeam({
      organizationId: req.tenant.organizationId,
      teamId: req.validated.params.teamId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      updates: req.validated.body,
    });
    sendSuccess(res, { data: { team } });
  },

  async manageMembers(req, res) {
    const team = await teamService.manageMembers({
      organizationId: req.tenant.organizationId,
      teamId: req.validated.params.teamId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      ...req.validated.body,
    });
    sendSuccess(res, { data: { team } });
  },

  async deleteTeam(req, res) {
    await teamService.deleteTeam({
      organizationId: req.tenant.organizationId,
      teamId: req.validated.params.teamId,
    });
    sendSuccess(res, { data: { deleted: true } });
  },
};
