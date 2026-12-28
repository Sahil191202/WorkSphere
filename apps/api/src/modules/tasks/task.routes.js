import { Router } from 'express';
import { authenticate } from '../../core/middleware/authenticate.js';
import { requirePermission } from '../../core/middleware/requirePermission.js';
import { tenantContext } from '../../core/middleware/tenantContext.js';
import { validate } from '../../core/middleware/validate.js';
import { PERMISSIONS } from '../tenants/permissions.js';
import { taskController } from './task.controller.js';
import {
  bulkUpdateTasksSchema,
  commentIdParamSchema,
  createCommentSchema,
  createTaskSchema,
  listCommentsSchema,
  listTasksSchema,
  taskIdParamSchema,
  updateCommentSchema,
  updateTaskSchema,
} from './task.schemas.js';

export function createProjectTasksRouter() {
  const router = Router({ mergeParams: true });

  router.use(authenticate, tenantContext);

  router.post(
    '/',
    requirePermission(PERMISSIONS.TASK_CREATE),
    validate(createTaskSchema),
    taskController.createTask
  );
  router.get(
    '/',
    requirePermission(PERMISSIONS.PROJECT_READ),
    validate(listTasksSchema),
    taskController.listProjectTasks
  );

  return router;
}

export function createTaskRouter() {
  const router = Router({ mergeParams: true });

  router.use(authenticate, tenantContext);

  // Static /bulk must precede /:taskId parameter route
  router.patch(
    '/bulk',
    requirePermission(PERMISSIONS.TASK_BULK_UPDATE),
    validate(bulkUpdateTasksSchema),
    taskController.bulkUpdateTasks
  );

  router.get(
    '/:taskId',
    requirePermission(PERMISSIONS.PROJECT_READ),
    validate(taskIdParamSchema),
    taskController.getTask
  );
  router.patch(
    '/:taskId',
    requirePermission(PERMISSIONS.TASK_UPDATE),
    validate(updateTaskSchema),
    taskController.updateTask
  );
  router.delete(
    '/:taskId',
    requirePermission(PERMISSIONS.TASK_DELETE),
    validate(taskIdParamSchema),
    taskController.deleteTask
  );

  router.post(
    '/:taskId/comments',
    requirePermission(PERMISSIONS.TASK_UPDATE),
    validate(createCommentSchema),
    taskController.addComment
  );
  router.get(
    '/:taskId/comments',
    requirePermission(PERMISSIONS.PROJECT_READ),
    validate(listCommentsSchema),
    taskController.listComments
  );
  router.patch(
    '/:taskId/comments/:commentId',
    requirePermission(PERMISSIONS.TASK_UPDATE),
    validate(updateCommentSchema),
    taskController.updateComment
  );
  router.delete(
    '/:taskId/comments/:commentId',
    requirePermission(PERMISSIONS.TASK_UPDATE),
    validate(commentIdParamSchema),
    taskController.deleteComment
  );

  return router;
}
