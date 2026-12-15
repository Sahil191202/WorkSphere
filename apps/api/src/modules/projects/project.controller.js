import { sendSuccess } from '../../core/utils/response.js';
import { projectService } from './project.service.js';

export const projectController = {
  async createProject(req, res) {
    const project = await projectService.createProject({
      organizationId: req.tenant.organizationId,
      createdBy: req.user.id,
      ...req.validated.body,
    });
    sendSuccess(res, { statusCode: 201, data: { project } });
  },

  async listProjects(req, res) {
    const { projects, meta } = await projectService.listProjects({
      organizationId: req.tenant.organizationId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      ...req.validated.query,
    });
    sendSuccess(res, { data: { projects }, meta });
  },

  async getProject(req, res) {
    const project = await projectService.getProjectById({
      organizationId: req.tenant.organizationId,
      projectId: req.validated.params.projectId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
    });
    sendSuccess(res, { data: { project } });
  },

  async updateProject(req, res) {
    const project = await projectService.updateProject({
      organizationId: req.tenant.organizationId,
      projectId: req.validated.params.projectId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      updates: req.validated.body,
    });
    sendSuccess(res, { data: { project } });
  },

  async manageMembers(req, res) {
    const project = await projectService.manageMembers({
      organizationId: req.tenant.organizationId,
      projectId: req.validated.params.projectId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      ...req.validated.body,
    });
    sendSuccess(res, { data: { project } });
  },

  async archiveProject(req, res) {
    const project = await projectService.archiveProject({
      organizationId: req.tenant.organizationId,
      projectId: req.validated.params.projectId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
    });
    sendSuccess(res, { data: { project } });
  },
};
