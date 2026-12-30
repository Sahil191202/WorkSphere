import { sendSuccess } from '../../core/utils/response.js';
import { tenantService as defaultTenantService } from './tenant.service.js';

export function createTenantController(service = defaultTenantService) {
  return {
    async createOrganization(req, res) {
      const result = await service.createOrganization({
        userId: req.user.id,
        ...req.validated.body,
      });
      sendSuccess(res, { statusCode: 201, data: result });
    },

    async getOrganization(req, res) {
      sendSuccess(res, {
        data: {
          organization: req.tenant.organization,
          myRole: req.tenant.role,
        },
      });
    },

    async updateOrganization(req, res) {
      const organization = await service.updateOrganization({
        organizationId: req.tenant.organizationId,
        updates: req.validated.body,
      });
      sendSuccess(res, { data: { organization } });
    },

    async deleteOrganization(req, res) {
      await service.deleteOrganization({
        organizationId: req.tenant.organizationId,
      });
      sendSuccess(res, { data: { deleted: true } });
    },

    async listMembers(req, res) {
      const { members, meta } = await service.listMembers({
        organizationId: req.tenant.organizationId,
        ...req.validated.query,
      });
      sendSuccess(res, { data: { members }, meta });
    },

    async createInvitation(req, res) {
      const { invitation } = await service.createInvitation({
        organization: req.tenant.organization,
        inviterId: req.user.id,
        ...req.validated.body,
      });
      sendSuccess(res, { statusCode: 201, data: { invitation } });
    },

    async listPendingInvitations(req, res) {
      const invitations = await service.listPendingInvitations({
        organizationId: req.tenant.organizationId,
      });
      sendSuccess(res, { data: { invitations } });
    },

    async revokeInvitation(req, res) {
      await service.revokeInvitation({
        organizationId: req.tenant.organizationId,
        invitationId: req.validated.params.invitationId,
      });
      sendSuccess(res, { data: { revoked: true } });
    },

    async acceptInvitation(req, res) {
      const result = await service.acceptInvitation({
        userId: req.user.id,
        token: req.validated.body.token,
      });
      sendSuccess(res, { data: result });
    },

    async rejectInvitation(req, res) {
      await service.rejectInvitation({
        userId: req.user.id,
        token: req.validated.body.token,
      });
      sendSuccess(res, { data: { rejected: true } });
    },

    async updateMemberRole(req, res) {
      const { membership } = await service.updateMemberRole({
        organizationId: req.tenant.organizationId,
        actorRole: req.tenant.role,
        targetUserId: req.validated.params.userId,
        newRole: req.validated.body.role,
      });
      sendSuccess(res, { data: { membership } });
    },

    async removeMember(req, res) {
      await service.removeMember({
        organizationId: req.tenant.organizationId,
        actorUserId: req.user.id,
        actorRole: req.tenant.role,
        targetUserId: req.validated.params.userId,
      });
      sendSuccess(res, { data: { removed: true } });
    },
  };
}
