import { sendSuccess } from '../../core/utils/response.js';
import { taskService } from './task.service.js';

export const taskController = {
  async createTask(req, res) {
    const rawKey = req.get('idempotency-key');
    const idempotencyKey = rawKey ? rawKey.trim().slice(0, 128) : null;

    const { task, idempotentReplay } = await taskService.createTask({
      organizationId: req.tenant.organizationId,
      projectId: req.validated.params.projectId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      idempotencyKey,
      ...req.validated.body,
    });

    sendSuccess(res, {
      statusCode: idempotentReplay ? 200 : 201,
      data: { task, idempotentReplay },
    });
  },

  async listProjectTasks(req, res) {
    const { tasks, meta } = await taskService.listProjectTasks({
      organizationId: req.tenant.organizationId,
      projectId: req.validated.params.projectId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      ...req.validated.query,
    });

    sendSuccess(res, { data: { tasks }, meta });
  },

  async getTask(req, res) {
    const result = await taskService.getTaskById({
      organizationId: req.tenant.organizationId,
      taskId: req.validated.params.taskId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
    });

    sendSuccess(res, { data: result });
  },

  async updateTask(req, res) {
    const task = await taskService.updateTask({
      organizationId: req.tenant.organizationId,
      taskId: req.validated.params.taskId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      updates: req.validated.body,
    });

    sendSuccess(res, { data: { task } });
  },

  async bulkUpdateTasks(req, res) {
    const result = await taskService.bulkUpdateTasks({
      organizationId: req.tenant.organizationId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      ...req.validated.body,
    });

    sendSuccess(res, { data: result });
  },

  async deleteTask(req, res) {
    await taskService.deleteTask({
      organizationId: req.tenant.organizationId,
      taskId: req.validated.params.taskId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
    });

    sendSuccess(res, { data: { deleted: true } });
  },

  async addComment(req, res) {
    const comment = await taskService.addComment({
      organizationId: req.tenant.organizationId,
      taskId: req.validated.params.taskId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      ...req.validated.body,
    });

    sendSuccess(res, { statusCode: 201, data: { comment } });
  },

  async listComments(req, res) {
    const { comments, meta } = await taskService.listComments({
      organizationId: req.tenant.organizationId,
      taskId: req.validated.params.taskId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
      ...req.validated.query,
    });

    sendSuccess(res, { data: { comments }, meta });
  },

  async updateComment(req, res) {
    const comment = await taskService.updateComment({
      organizationId: req.tenant.organizationId,
      taskId: req.validated.params.taskId,
      commentId: req.validated.params.commentId,
      actorUserId: req.user.id,
      body: req.validated.body.body,
    });

    sendSuccess(res, { data: { comment } });
  },

  async deleteComment(req, res) {
    await taskService.deleteComment({
      organizationId: req.tenant.organizationId,
      taskId: req.validated.params.taskId,
      commentId: req.validated.params.commentId,
      actorUserId: req.user.id,
      actorRole: req.tenant.role,
    });

    sendSuccess(res, { data: { deleted: true } });
  },
};
