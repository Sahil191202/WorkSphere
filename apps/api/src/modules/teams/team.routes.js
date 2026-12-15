import { Router } from 'express';
import { authenticate } from '../../core/middleware/authenticate.js';
import { requirePermission } from '../../core/middleware/requirePermission.js';
import { tenantContext } from '../../core/middleware/tenantContext.js';
import { validate } from '../../core/middleware/validate.js';
import { PERMISSIONS } from '../tenants/permissions.js';
import { teamController } from './team.controller.js';
import {
  createTeamSchema,
  listTeamsSchema,
  manageTeamMembersSchema,
  teamIdParamSchema,
  updateTeamSchema,
} from './team.schemas.js';

export function createTeamRouter() {
  const router = Router({ mergeParams: true });

  router.use(authenticate, tenantContext);

  router.post(
    '/',
    requirePermission(PERMISSIONS.TEAM_CREATE),
    validate(createTeamSchema),
    teamController.createTeam
  );
  router.get(
    '/',
    requirePermission(PERMISSIONS.MEMBER_READ_DIRECTORY),
    validate(listTeamsSchema),
    teamController.listTeams
  );
  router.get(
    '/:teamId',
    requirePermission(PERMISSIONS.MEMBER_READ_DIRECTORY),
    validate(teamIdParamSchema),
    teamController.getTeam
  );
  router.patch(
    '/:teamId',
    requirePermission(PERMISSIONS.TEAM_MANAGE),
    validate(updateTeamSchema),
    teamController.updateTeam
  );
  router.patch(
    '/:teamId/members',
    requirePermission(PERMISSIONS.TEAM_MANAGE),
    validate(manageTeamMembersSchema),
    teamController.manageMembers
  );
  router.delete(
    '/:teamId',
    requirePermission(PERMISSIONS.TEAM_CREATE),
    validate(teamIdParamSchema),
    teamController.deleteTeam
  );

  return router;
}
