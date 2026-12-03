import mongoose from 'mongoose';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/AppError.js';
import { getPermissionsForRole } from '../../modules/tenants/permissions.js';
import { tenantRepository } from '../../modules/tenants/tenant.repository.js';

/**
 * Resolves and verifies tenant membership for `:orgId` from the authenticated user.
 * Fails closed: never trusts client-supplied roles or body organizationId fields.
 */
export async function tenantContext(req, _res, next) {
  const { orgId } = req.params;

  if (!orgId || !mongoose.Types.ObjectId.isValid(orgId)) {
    return next(new BadRequestError('Invalid organization ID', 'INVALID_ORG_ID'));
  }

  const organization = await tenantRepository.findOrganizationById(orgId);
  if (!organization) {
    return next(new NotFoundError('Organization not found', 'ORG_NOT_FOUND'));
  }

  if (organization.status !== 'ACTIVE') {
    return next(new ForbiddenError('Organization is suspended', 'ORG_SUSPENDED'));
  }

  const membership = await tenantRepository.findActiveMembership(orgId, req.user.id);
  if (!membership) {
    return next(
      new ForbiddenError('You do not have access to this organization', 'ORG_ACCESS_DENIED')
    );
  }

  req.tenant = {
    organizationId: String(organization._id),
    organization,
    membershipId: String(membership._id),
    role: membership.role,
    permissions: getPermissionsForRole(membership.role),
  };

  return next();
}
