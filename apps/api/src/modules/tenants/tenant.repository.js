import { createTenantRepository } from '../../core/database/TenantRepository.js';
import { InvitationModel } from './invitation.model.js';
import { MembershipModel } from './membership.model.js';
import { OrganizationModel } from './organization.model.js';

const membershipTenantRepo = createTenantRepository(MembershipModel);
const invitationTenantRepo = createTenantRepository(InvitationModel);

export const tenantRepository = {
  // Organization operations (organizations are the root tenant entities themselves)
  createOrganization(data, session) {
    if (session) {
      return OrganizationModel.create([data], { session }).then((docs) => docs[0]);
    }
    return OrganizationModel.create(data);
  },

  findOrganizationById(orgId) {
    return OrganizationModel.findById(orgId).exec();
  },

  findOrganizationBySlug(slug) {
    return OrganizationModel.findOne({ slug: slug.toLowerCase().trim() }).exec();
  },

  updateOrganizationById(orgId, update) {
    return OrganizationModel.findByIdAndUpdate(orgId, update, {
      new: true,
      runValidators: true,
    }).exec();
  },

  deleteOrganizationById(orgId, session) {
    return OrganizationModel.deleteOne({ _id: orgId }, { session }).exec();
  },

  // Tenant-scoped Membership operations (strictly bound to organizationId)
  createMembership(organizationId, data, session) {
    return membershipTenantRepo.create(organizationId, data, session);
  },

  findActiveMembership(organizationId, userId) {
    return membershipTenantRepo.findOne(organizationId, {
      userId,
      status: 'ACTIVE',
    });
  },

  findAnyMembership(organizationId, userId, session) {
    return membershipTenantRepo.findOne(organizationId, { userId }, { session });
  },

  listMembers(organizationId, { role, skip = 0, limit = 20 } = {}) {
    const filter = { status: 'ACTIVE' };
    if (role) filter.role = role;

    return membershipTenantRepo.find(organizationId, filter, {
      populate: { path: 'userId', select: 'name email avatarUrl' },
      sort: { createdAt: 1 },
      skip,
      limit,
      lean: true,
    });
  },

  countMembers(organizationId, { role } = {}) {
    const filter = { status: 'ACTIVE' };
    if (role) filter.role = role;
    return membershipTenantRepo.count(organizationId, filter);
  },

  findActiveMembershipsByUserIds(organizationId, userIds) {
    return membershipTenantRepo.find(
      organizationId,
      { userId: { $in: userIds }, status: 'ACTIVE' },
      { select: 'userId role', lean: true }
    );
  },

  updateMembership(organizationId, userId, update, session) {
    return membershipTenantRepo.findOneAndUpdate(
      organizationId,
      { userId },
      update,
      { session }
    );
  },

  // Explicit cross-tenant lookup for the user's own workspace switcher
  listActiveMembershipsForUser(userId) {
    return MembershipModel.find({ userId, status: 'ACTIVE' })
      .setOptions({ bypassTenantGuard: true })
      .populate({
        path: 'organizationId',
        match: { status: 'ACTIVE' },
        select: 'name slug logoUrl status createdAt',
      })
      .sort({ createdAt: 1 })
      .lean()
      .exec();
  },

  // Tenant-scoped Invitation operations
  createInvitation(organizationId, data) {
    return invitationTenantRepo.create(organizationId, data);
  },

  listPendingInvitations(organizationId) {
    return invitationTenantRepo.find(
      organizationId,
      { status: 'PENDING', expiresAt: { $gt: new Date() } },
      {
        populate: { path: 'invitedBy', select: 'name email' },
        sort: { createdAt: -1 },
        lean: true,
      }
    );
  },

  revokeInvitationById(organizationId, invitationId) {
    return invitationTenantRepo.findOneAndUpdate(
      organizationId,
      { _id: invitationId, status: 'PENDING' },
      { $set: { status: 'REVOKED' } }
    );
  },

  findPendingInvitationByEmail(organizationId, email) {
    return invitationTenantRepo.findOne(organizationId, {
      email: email.toLowerCase().trim(),
      status: 'PENDING',
      expiresAt: { $gt: new Date() },
    });
  },

  revokePendingInvitationsForEmail(organizationId, email) {
    return InvitationModel.updateMany(
      { organizationId, email: email.toLowerCase().trim(), status: 'PENDING' },
      { $set: { status: 'REVOKED' } }
    ).exec();
  },

  // Explicit token-based invitation lookup prior to org membership existing
  findInvitationByTokenHash(tokenHash, session) {
    return InvitationModel.findOne({
      tokenHash,
      status: 'PENDING',
      expiresAt: { $gt: new Date() },
    })
      .setOptions({ bypassTenantGuard: true })
      .session(session || null)
      .exec();
  },

  consumeInvitation(organizationId, invitationId, newStatus, session) {
    return invitationTenantRepo.findOneAndUpdate(
      organizationId,
      { _id: invitationId, status: 'PENDING' },
      { $set: { status: newStatus } },
      { session }
    );
  },

  deleteAllTenantMembershipsAndInvites(organizationId, session) {
    return Promise.all([
      MembershipModel.deleteMany({ organizationId }, { session }).exec(),
      InvitationModel.deleteMany({ organizationId }, { session }).exec(),
    ]);
  },
};
