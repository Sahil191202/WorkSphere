import { Router } from 'express';
import { authenticate } from '../../core/middleware/authenticate.js';
import { requirePermission } from '../../core/middleware/requirePermission.js';
import { tenantContext } from '../../core/middleware/tenantContext.js';
import { validate } from '../../core/middleware/validate.js';
import { PERMISSIONS } from './permissions.js';
import { createTenantController } from './tenant.controller.js';
import {
  createInvitationSchema,
  createOrgSchema,
  invitationIdParamSchema,
  invitationTokenSchema,
  listMembersSchema,
  memberUserParamSchema,
  updateMemberRoleSchema,
  updateOrgSchema,
} from './tenant.schemas.js';

export function createTenantRouter({ tenantService } = {}) {
  const router = Router();
  const controller = createTenantController(tenantService);

  router.use(authenticate);

  // Non-tenant-scoped organization & invitation actions
  router.post('/', validate(createOrgSchema), controller.createOrganization);
  router.post('/invitations/accept', validate(invitationTokenSchema), controller.acceptInvitation);
  router.post('/invitations/reject', validate(invitationTokenSchema), controller.rejectInvitation);

  // Tenant-scoped routes: every route under /:orgId enforces live membership via tenantContext
  const orgRouter = Router({ mergeParams: true });
  orgRouter.use(tenantContext);

  orgRouter.get('/', controller.getOrganization);
  orgRouter.patch(
    '/',
    requirePermission(PERMISSIONS.ORG_UPDATE_SETTINGS),
    validate(updateOrgSchema),
    controller.updateOrganization
  );
  orgRouter.delete(
    '/',
    requirePermission(PERMISSIONS.ORG_DELETE),
    controller.deleteOrganization
  );

  orgRouter.get(
    '/members',
    requirePermission(PERMISSIONS.MEMBER_READ_DIRECTORY),
    validate(listMembersSchema),
    controller.listMembers
  );
  orgRouter.patch(
    '/members/:userId/role',
    requirePermission(PERMISSIONS.ORG_UPDATE_SETTINGS),
    validate(updateMemberRoleSchema),
    controller.updateMemberRole
  );
  orgRouter.delete(
    '/members/:userId',
    requirePermission(PERMISSIONS.MEMBER_REMOVE),
    validate(memberUserParamSchema),
    controller.removeMember
  );

  orgRouter.get(
    '/invitations',
    requirePermission(PERMISSIONS.MEMBER_INVITE),
    controller.listPendingInvitations
  );
  orgRouter.post(
    '/invitations',
    requirePermission(PERMISSIONS.MEMBER_INVITE),
    validate(createInvitationSchema),
    controller.createInvitation
  );
  orgRouter.delete(
    '/invitations/:invitationId',
    requirePermission(PERMISSIONS.MEMBER_INVITE),
    validate(invitationIdParamSchema),
    controller.revokeInvitation
  );

  router.use('/:orgId', orgRouter);

  return router;
}
