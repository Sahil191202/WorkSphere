import crypto from 'node:crypto';
import { runInTransaction } from '../../core/database/mongoose.js';
import { mailer as defaultMailer } from '../../core/email/mailer.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/AppError.js';
import { generateOpaqueToken, hashToken } from '../../core/utils/crypto.js';
import { userRepository } from '../users/user.repository.js';
import { tenantRepository } from './tenant.repository.js';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function slugifyName(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'workspace';
}

export function createTenantService({ mailer = defaultMailer } = {}) {
  return {
    async createOrganization({ userId, name, slug }) {
      let finalSlug = slug ? slug.toLowerCase().trim() : slugifyName(name);

      if (slug) {
        const existing = await tenantRepository.findOrganizationBySlug(finalSlug);
        if (existing) {
          throw new ConflictError('Organization slug is already taken', 'ORG_SLUG_TAKEN');
        }
      } else {
        const existing = await tenantRepository.findOrganizationBySlug(finalSlug);
        if (existing) {
          finalSlug = `${finalSlug}-${crypto.randomBytes(2).toString('hex')}`;
        }
      }

      return runInTransaction(async (session) => {
        const organization = await tenantRepository.createOrganization(
          {
            name,
            slug: finalSlug,
            ownerId: userId,
          },
          session
        );

        const membership = await tenantRepository.createMembership(
          organization._id,
          {
            userId,
            role: 'OWNER',
            status: 'ACTIVE',
            invitedBy: userId,
          },
          session
        );

        return { organization, membership };
      });
    },

    async listOrganizationsForUser(userId) {
      const memberships = await tenantRepository.listActiveMembershipsForUser(userId);
      return memberships
        .filter((m) => m.organizationId)
        .map((m) => ({
          organization: m.organizationId,
          role: m.role,
          joinedAt: m.joinedAt,
        }));
    },

    async updateOrganization({ organizationId, updates }) {
      const setPayload = {};
      if (updates.name !== undefined) setPayload.name = updates.name;
      if (updates.logoUrl !== undefined) setPayload.logoUrl = updates.logoUrl;
      if (updates.settings?.allowPublicProjects !== undefined) {
        setPayload['settings.allowPublicProjects'] = updates.settings.allowPublicProjects;
      }

      return tenantRepository.updateOrganizationById(organizationId, { $set: setPayload });
    },

    async deleteOrganization({ organizationId }) {
      await runInTransaction(async (session) => {
        await tenantRepository.deleteAllTenantMembershipsAndInvites(organizationId, session);
        await tenantRepository.deleteOrganizationById(organizationId, session);
      });
    },

    async listMembers({ organizationId, page = 1, limit = 20, role }) {
      const skip = (page - 1) * limit;
      const [members, total] = await Promise.all([
        tenantRepository.listMembers(organizationId, { role, skip, limit }),
        tenantRepository.countMembers(organizationId, { role }),
      ]);

      return {
        members,
        meta: { page, limit, total },
      };
    },

    async createInvitation({ organization, inviterId, email, role }) {
      const normalizedEmail = email.toLowerCase().trim();

      const existingUser = await userRepository.findByEmail(normalizedEmail);
      if (existingUser) {
        const existingMembership = await tenantRepository.findActiveMembership(
          organization._id,
          existingUser._id
        );
        if (existingMembership) {
          throw new ConflictError(
            'User is already an active member of this organization',
            'ALREADY_ORG_MEMBER'
          );
        }
      }

      // Revoke older pending invites to this email so only the latest token is valid
      await tenantRepository.revokePendingInvitationsForEmail(organization._id, normalizedEmail);

      const rawToken = generateOpaqueToken(32);
      const invitation = await tenantRepository.createInvitation(organization._id, {
        email: normalizedEmail,
        role,
        tokenHash: hashToken(rawToken),
        invitedBy: inviterId,
        expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
      });

      await mailer.sendOrganizationInvitation({
        email: normalizedEmail,
        organizationId: String(organization._id),
        organizationName: organization.name,
        role,
        token: rawToken,
      });

      return { invitation };
    },

    async listPendingInvitations({ organizationId }) {
      return tenantRepository.listPendingInvitations(organizationId);
    },

    async revokeInvitation({ organizationId, invitationId }) {
      const revoked = await tenantRepository.revokeInvitationById(organizationId, invitationId);
      if (!revoked) {
        throw new NotFoundError('Pending invitation not found', 'INVITATION_NOT_FOUND');
      }
      return revoked;
    },

    async acceptInvitation({ userId, token }) {
      const user = await userRepository.findById(userId);
      if (!user) {
        throw new NotFoundError('User not found', 'USER_NOT_FOUND');
      }

      return runInTransaction(async (session) => {
        const invitation = await tenantRepository.findInvitationByTokenHash(
          hashToken(token),
          session
        );
        if (!invitation) {
          throw new BadRequestError(
            'Invitation token is invalid or expired',
            'INVALID_INVITATION_TOKEN'
          );
        }

        if (invitation.email !== user.email.toLowerCase()) {
          throw new ForbiddenError(
            'This invitation was issued for a different email address',
            'INVITATION_EMAIL_MISMATCH'
          );
        }

        const consumed = await tenantRepository.consumeInvitation(
          invitation.organizationId,
          invitation._id,
          'ACCEPTED',
          session
        );
        if (!consumed) {
          throw new ConflictError('Invitation has already been processed', 'INVITATION_CONSUMED');
        }

        const existing = await tenantRepository.findAnyMembership(
          invitation.organizationId,
          userId,
          session
        );

        let membership;
        if (existing) {
          if (existing.status === 'ACTIVE') {
            throw new ConflictError('Already an active member', 'ALREADY_ORG_MEMBER');
          }
          membership = await tenantRepository.updateMembership(
            invitation.organizationId,
            userId,
            {
              $set: {
                status: 'ACTIVE',
                role: invitation.role,
                invitedBy: invitation.invitedBy,
                joinedAt: new Date(),
              },
            },
            session
          );
        } else {
          membership = await tenantRepository.createMembership(
            invitation.organizationId,
            {
              userId,
              role: invitation.role,
              status: 'ACTIVE',
              invitedBy: invitation.invitedBy,
            },
            session
          );
        }

        return { membership, organizationId: String(invitation.organizationId) };
      });
    },

    async rejectInvitation({ userId, token }) {
      const user = await userRepository.findById(userId);
      if (!user) {
        throw new NotFoundError('User not found', 'USER_NOT_FOUND');
      }

      const invitation = await tenantRepository.findInvitationByTokenHash(hashToken(token));
      if (!invitation) {
        throw new BadRequestError(
          'Invitation token is invalid or expired',
          'INVALID_INVITATION_TOKEN'
        );
      }

      if (invitation.email !== user.email.toLowerCase()) {
        throw new ForbiddenError(
          'This invitation was issued for a different email address',
          'INVITATION_EMAIL_MISMATCH'
        );
      }

      await tenantRepository.consumeInvitation(invitation.organizationId, invitation._id, 'REJECTED');
    },

    async updateMemberRole({ organizationId, actorRole, targetUserId, newRole }) {
      const targetMembership = await tenantRepository.findActiveMembership(
        organizationId,
        targetUserId
      );
      if (!targetMembership) {
        throw new NotFoundError('Organization member not found', 'MEMBER_NOT_FOUND');
      }

      if (targetMembership.role === 'OWNER') {
        throw new ForbiddenError(
          'Cannot modify the Organization Owner role directly',
          'CANNOT_MODIFY_OWNER'
        );
      }

      // Only Owner may promote/demote Admins to prevent Admin-to-Admin tampering
      if (
        actorRole !== 'OWNER' &&
        (targetMembership.role === 'ADMIN' || newRole === 'ADMIN')
      ) {
        throw new ForbiddenError(
          'Only the Organization Owner can manage Admin roles',
          'OWNER_ONLY_ACTION'
        );
      }

      const updated = await tenantRepository.updateMembership(organizationId, targetUserId, {
        $set: { role: newRole },
      });
      return { membership: updated };
    },

    async removeMember({ organizationId, actorUserId, actorRole, targetUserId }) {
      const targetMembership = await tenantRepository.findActiveMembership(
        organizationId,
        targetUserId
      );
      if (!targetMembership) {
        throw new NotFoundError('Organization member not found', 'MEMBER_NOT_FOUND');
      }

      if (targetMembership.role === 'OWNER') {
        throw new ForbiddenError('Cannot remove the Organization Owner', 'CANNOT_REMOVE_OWNER');
      }

      if (actorRole !== 'OWNER' && targetMembership.role === 'ADMIN') {
        throw new ForbiddenError(
          'Only the Organization Owner can remove Admins',
          'OWNER_ONLY_ACTION'
        );
      }

      if (String(actorUserId) === String(targetUserId)) {
        throw new BadRequestError('Use leave-organization flow to remove yourself', 'CANNOT_SELF_REMOVE');
      }

      await tenantRepository.updateMembership(organizationId, targetUserId, {
        $set: { status: 'REMOVED' },
      });
    },

    /**
     * Verifies that all provided userIds hold ACTIVE membership in the given organization.
     * Prevents cross-tenant user linking (e.g., adding an Org B user to an Org A project).
     */
    async assertUsersAreActiveMembers(organizationId, userIds = []) {
      const uniqueIds = [...new Set(userIds.map(String))];
      if (uniqueIds.length === 0) return;

      const activeMemberships = await tenantRepository.findActiveMembershipsByUserIds(
        organizationId,
        uniqueIds
      );

      if (activeMemberships.length !== uniqueIds.length) {
        const foundSet = new Set(activeMemberships.map((m) => String(m.userId)));
        const invalidIds = uniqueIds.filter((id) => !foundSet.has(id));
        throw new BadRequestError(
          'One or more users are not active members of this organization',
          'INVALID_ORG_MEMBERS',
          { invalidUserIds: invalidIds }
        );
      }
    },
  };
}

export const tenantService = createTenantService();
