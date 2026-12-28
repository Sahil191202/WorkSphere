import { runInTransaction } from '../../core/database/mongoose.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/AppError.js';
import { projectService } from '../projects/project.service.js';
import { tenantService } from '../tenants/tenant.service.js';
import { commentRepository } from './comment.repository.js';
import { TaskModel } from './task.model.js';
import { taskRepository } from './task.repository.js';

export const taskService = {
  async createTask({
    organizationId,
    projectId,
    actorUserId,
    actorRole,
    idempotencyKey = null,
    title,
    description,
    status,
    priority,
    order,
    parentTaskId,
    assigneeIds = [],
    labels = [],
    dueDate = null,
  }) {
    await projectService.assertProjectAccess({
      organizationId,
      projectId,
      actorUserId,
      actorRole,
    });

    if (idempotencyKey) {
      const existing = await taskRepository.findByIdempotencyKey(
        organizationId,
        projectId,
        idempotencyKey
      );
      if (existing) {
        return { task: existing, idempotentReplay: true };
      }
    }

    await tenantService.assertUsersAreActiveMembers(organizationId, assigneeIds);

    if (parentTaskId) {
      const parentTask = await taskRepository.findById(organizationId, parentTaskId);
      if (!parentTask || String(parentTask.projectId) !== String(projectId)) {
        throw new BadRequestError(
          'Parent task must exist within the same project',
          'INVALID_PARENT_TASK'
        );
      }
      if (parentTask.parentTaskId) {
        throw new BadRequestError(
          'Subtasks cannot be nested more than one level deep',
          'MAX_SUBTASK_DEPTH'
        );
      }
    }

    try {
      const task = await runInTransaction(async (session) => {
        const taskKey = await projectService.allocateNextTaskKey(
          organizationId,
          projectId,
          session
        );

        return taskRepository.create(
          organizationId,
          {
            projectId,
            taskKey,
            parentTaskId: parentTaskId || null,
            title,
            description,
            status,
            priority,
            order,
            assigneeIds: [...new Set(assigneeIds.map(String))],
            reporterId: actorUserId,
            labels,
            dueDate,
            completedAt: status === 'DONE' ? new Date() : null,
            idempotencyKey: idempotencyKey || null,
            version: 1,
          },
          session
        );
      });

      return { task, idempotentReplay: false };
    } catch (err) {
      // Handle concurrent identical Idempotency-Key race cleanly
      if (err?.code === 11000 && idempotencyKey) {
        const existing = await taskRepository.findByIdempotencyKey(
          organizationId,
          projectId,
          idempotencyKey
        );
        if (existing) {
          return { task: existing, idempotentReplay: true };
        }
      }
      throw err;
    }
  },

  async listProjectTasks({
    organizationId,
    projectId,
    actorUserId,
    actorRole,
    page = 1,
    limit = 50,
    status,
    priority,
    assigneeId,
    label,
    includeSubtasks = false,
    search,
  }) {
    await projectService.assertProjectAccess({
      organizationId,
      projectId,
      actorUserId,
      actorRole,
    });

    const filter = { projectId };
    if (!includeSubtasks) {
      filter.parentTaskId = null;
    }
    if (status) filter.status = status;
    if (priority) filter.priority = priority;
    if (assigneeId) filter.assigneeIds = assigneeId;
    if (label) filter.labels = label;
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { title: { $regex: escaped, $options: 'i' } },
        { taskKey: { $regex: escaped, $options: 'i' } },
      ];
    }

    const skip = (page - 1) * limit;
    const [tasks, total] = await Promise.all([
      taskRepository.list(organizationId, filter, { skip, limit }),
      taskRepository.count(organizationId, filter),
    ]);

    return { tasks, meta: { page, limit, total } };
  },

  async getTaskById({ organizationId, taskId, actorUserId, actorRole }) {
    const task = await taskRepository.findById(organizationId, taskId, {
      populate: [
        { path: 'assigneeIds', select: 'name email avatarUrl' },
        { path: 'reporterId', select: 'name email avatarUrl' },
      ],
    });
    if (!task) {
      throw new NotFoundError('Task not found', 'TASK_NOT_FOUND');
    }

    await projectService.assertProjectAccess({
      organizationId,
      projectId: task.projectId,
      actorUserId,
      actorRole,
    });

    const subtasks = await taskRepository.findSubtasks(organizationId, task._id);
    return { task, subtasks };
  },

  async updateTask({ organizationId, taskId, actorUserId, actorRole, updates }) {
    const existing = await taskRepository.findById(organizationId, taskId);
    if (!existing) {
      throw new NotFoundError('Task not found', 'TASK_NOT_FOUND');
    }

    await projectService.assertProjectAccess({
      organizationId,
      projectId: existing.projectId,
      actorUserId,
      actorRole,
    });

    if (updates.assigneeIds !== undefined) {
      await tenantService.assertUsersAreActiveMembers(organizationId, updates.assigneeIds);
    }

    const setPayload = {};
    for (const field of [
      'title',
      'description',
      'status',
      'priority',
      'order',
      'labels',
      'dueDate',
    ]) {
      if (updates[field] !== undefined) {
        setPayload[field] = updates[field];
      }
    }
    if (updates.assigneeIds !== undefined) {
      setPayload.assigneeIds = [...new Set(updates.assigneeIds.map(String))];
    }
    if (updates.status !== undefined) {
      if (updates.status === 'DONE' && existing.status !== 'DONE') {
        setPayload.completedAt = new Date();
      } else if (updates.status !== 'DONE' && existing.status === 'DONE') {
        setPayload.completedAt = null;
      }
    }

    const updated = await taskRepository.findOneAndUpdate(
      organizationId,
      { _id: taskId, version: updates.version },
      {
        $set: setPayload,
        $inc: { version: 1 },
      },
      {
        populate: [
          { path: 'assigneeIds', select: 'name email avatarUrl' },
          { path: 'reporterId', select: 'name email avatarUrl' },
        ],
      }
    );

    if (!updated) {
      const latest = await taskRepository.findById(organizationId, taskId);
      if (!latest) {
        throw new NotFoundError('Task not found', 'TASK_NOT_FOUND');
      }
      throw new ConflictError(
        'Task was modified by another user. Refresh and retry.',
        'CONFLICT_STALE_VERSION',
        { currentVersion: latest.version, latestTask: latest }
      );
    }

    return updated;
  },

  async bulkUpdateTasks({
    organizationId,
    actorUserId,
    actorRole,
    taskIds,
    status,
    priority,
    assigneeIds,
  }) {
    const uniqueTaskIds = [...new Set(taskIds.map(String))];
    const tasks = await taskRepository.findByIds(organizationId, uniqueTaskIds);

    if (tasks.length !== uniqueTaskIds.length) {
      throw new NotFoundError('One or more tasks were not found', 'TASK_NOT_FOUND');
    }

    const uniqueProjectIds = [...new Set(tasks.map((t) => String(t.projectId)))];
    await Promise.all(
      uniqueProjectIds.map((projectId) =>
        projectService.assertProjectAccess({
          organizationId,
          projectId,
          actorUserId,
          actorRole,
        })
      )
    );

    if (assigneeIds !== undefined) {
      await tenantService.assertUsersAreActiveMembers(organizationId, assigneeIds);
    }

    const setPayload = {};
    if (status !== undefined) {
      setPayload.status = status;
      setPayload.completedAt = status === 'DONE' ? new Date() : null;
    }
    if (priority !== undefined) setPayload.priority = priority;
    if (assigneeIds !== undefined) {
      setPayload.assigneeIds = [...new Set(assigneeIds.map(String))];
    }

    const modifiedCount = await runInTransaction(async (session) => {
      const res = await TaskModel.updateMany(
        { organizationId, _id: { $in: uniqueTaskIds } },
        { $set: setPayload, $inc: { version: 1 } },
        { session }
      ).exec();
      return res.modifiedCount;
    });

    return { updatedCount: modifiedCount };
  },

  async deleteTask({ organizationId, taskId, actorUserId, actorRole }) {
    const task = await taskRepository.findById(organizationId, taskId);
    if (!task) {
      throw new NotFoundError('Task not found', 'TASK_NOT_FOUND');
    }

    await projectService.assertProjectAccess({
      organizationId,
      projectId: task.projectId,
      actorUserId,
      actorRole,
    });

    if (actorRole === 'EMPLOYEE' && String(task.reporterId) !== String(actorUserId)) {
      throw new ForbiddenError(
        'Employees can only delete tasks they created',
        'TASK_DELETE_DENIED'
      );
    }

    await runInTransaction(async (session) => {
      await commentRepository.deleteByTask(organizationId, task._id, session);
      await taskRepository.deleteSubtasks(organizationId, task._id, session);
      await taskRepository.deleteOne(organizationId, { _id: task._id }, { session });
    });
  },

  async addComment({ organizationId, taskId, actorUserId, actorRole, body, mentions = [] }) {
    const task = await taskRepository.findById(organizationId, taskId);
    if (!task) {
      throw new NotFoundError('Task not found', 'TASK_NOT_FOUND');
    }

    await projectService.assertProjectAccess({
      organizationId,
      projectId: task.projectId,
      actorUserId,
      actorRole,
    });

    if (mentions.length > 0) {
      await tenantService.assertUsersAreActiveMembers(organizationId, mentions);
    }

    return runInTransaction(async (session) => {
      const comment = await commentRepository.create(
        organizationId,
        {
          projectId: task.projectId,
          taskId: task._id,
          authorId: actorUserId,
          body,
          mentions: [...new Set(mentions.map(String))],
        },
        session
      );

      await taskRepository.findOneAndUpdate(
        organizationId,
        { _id: task._id },
        { $inc: { commentCount: 1 } },
        { session }
      );

      return comment.populate({ path: 'authorId', select: 'name email avatarUrl' });
    });
  },

  async listComments({ organizationId, taskId, actorUserId, actorRole, page = 1, limit = 50 }) {
    const task = await taskRepository.findById(organizationId, taskId);
    if (!task) {
      throw new NotFoundError('Task not found', 'TASK_NOT_FOUND');
    }

    await projectService.assertProjectAccess({
      organizationId,
      projectId: task.projectId,
      actorUserId,
      actorRole,
    });

    const skip = (page - 1) * limit;
    const [comments, total] = await Promise.all([
      commentRepository.listByTask(organizationId, task._id, { skip, limit }),
      commentRepository.countByTask(organizationId, task._id),
    ]);

    return { comments, meta: { page, limit, total } };
  },

  async updateComment({ organizationId, taskId, commentId, actorUserId, body }) {
    const comment = await commentRepository.findById(organizationId, commentId);
    if (!comment || String(comment.taskId) !== String(taskId) || comment.deletedAt) {
      throw new NotFoundError('Comment not found', 'COMMENT_NOT_FOUND');
    }

    if (String(comment.authorId) !== String(actorUserId)) {
      throw new ForbiddenError('Only the author can edit this comment', 'COMMENT_EDIT_DENIED');
    }

    return commentRepository.findOneAndUpdate(
      organizationId,
      { _id: commentId },
      { $set: { body, editedAt: new Date() } },
      { populate: { path: 'authorId', select: 'name email avatarUrl' } }
    );
  },

  async deleteComment({ organizationId, taskId, commentId, actorUserId, actorRole }) {
    const comment = await commentRepository.findById(organizationId, commentId);
    if (!comment || String(comment.taskId) !== String(taskId) || comment.deletedAt) {
      throw new NotFoundError('Comment not found', 'COMMENT_NOT_FOUND');
    }

    const isAdminOrOwner = actorRole === 'OWNER' || actorRole === 'ADMIN';
    if (!isAdminOrOwner && String(comment.authorId) !== String(actorUserId)) {
      throw new ForbiddenError('Only the author or an admin can delete this comment', 'COMMENT_DELETE_DENIED');
    }

    await runInTransaction(async (session) => {
      await commentRepository.findOneAndUpdate(
        organizationId,
        { _id: commentId, deletedAt: null },
        { $set: { deletedAt: new Date() } },
        { session }
      );
      await taskRepository.findOneAndUpdate(
        organizationId,
        { _id: taskId, commentCount: { $gt: 0 } },
        { $inc: { commentCount: -1 } },
        { session }
      );
    });
  },
};
