import { Router } from 'express';
import { authenticate } from '../../core/middleware/authenticate.js';
import { requirePermission } from '../../core/middleware/requirePermission.js';
import { tenantContext } from '../../core/middleware/tenantContext.js';
import { validate } from '../../core/middleware/validate.js';
import { PERMISSIONS } from '../tenants/permissions.js';
import { projectController } from './project.controller.js';
import {
  createProjectSchema,
  listProjectsSchema,
  manageProjectMembersSchema,
  projectIdParamSchema,
  updateProjectSchema,
} from './project.schemas.js';

export function createProjectRouter() {
  const router = Router({ mergeParams: true });

  router.use(authenticate, tenantContext);

  router.post(
    '/',
    requirePermission(PERMISSIONS.PROJECT_CREATE),
    validate(createProjectSchema),
    projectController.createProject
  );
  router.get(
    '/',
    requirePermission(PERMISSIONS.PROJECT_READ),
    validate(listProjectsSchema),
    projectController.listProjects
  );
  router.get(
    '/:projectId',
    requirePermission(PERMISSIONS.PROJECT_READ),
    validate(projectIdParamSchema),
    projectController.getProject
  );
  router.patch(
    '/:projectId',
    requirePermission(PERMISSIONS.PROJECT_UPDATE),
    validate(updateProjectSchema),
    projectController.updateProject
  );
  router.patch(
    '/:projectId/members',
    requirePermission(PERMISSIONS.PROJECT_MANAGE_MEMBERS),
    validate(manageProjectMembersSchema),
    projectController.manageMembers
  );
  router.post(
    '/:projectId/archive',
    requirePermission(PERMISSIONS.PROJECT_ARCHIVE),
    validate(projectIdParamSchema),
    projectController.archiveProject
  );

  return router;
}
