import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { createTenantRepository } from '../../src/core/database/TenantRepository.js';
import { MembershipModel } from '../../src/modules/tenants/membership.model.js';

describe('Fail-Closed Tenant Isolation Guards', () => {
  const userId = new mongoose.Types.ObjectId();

  it('blocks MembershipModel.find() without organizationId', async () => {
    await expect(MembershipModel.find({ userId }).exec()).rejects.toThrow(/TenantGuard/);
  });

  it('blocks MembershipModel.findOne() with operator injection { $ne: null }', async () => {
    await expect(
      MembershipModel.findOne({ organizationId: { $ne: null }, userId }).exec()
    ).rejects.toThrow(/TenantGuard/);
  });

  it('blocks MembershipModel.updateOne() and deleteOne() without organizationId', async () => {
    await expect(
      MembershipModel.updateOne({ userId }, { $set: { role: 'OWNER' } }).exec()
    ).rejects.toThrow(/TenantGuard/);

    await expect(MembershipModel.deleteOne({ userId }).exec()).rejects.toThrow(/TenantGuard/);
  });

  it('blocks MembershipModel.aggregate() without leading $match.organizationId', async () => {
    await expect(
      MembershipModel.aggregate([{ $match: { status: 'ACTIVE' } }]).exec()
    ).rejects.toThrow(/TenantGuard/);
  });

  it('TenantRepository throws immediately when organizationId is omitted or invalid', () => {
    const repo = createTenantRepository(MembershipModel);
    expect(() => repo.find(null, {})).toThrow(/TenantRepository/);
    expect(() => repo.find('not-an-object-id', {})).toThrow(/TenantRepository/);
  });
});
