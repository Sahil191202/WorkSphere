import mongoose from 'mongoose';

function assertTenantId(organizationId) {
  if (!organizationId || !mongoose.Types.ObjectId.isValid(String(organizationId))) {
    throw new Error('[TenantRepository] Valid organizationId is required for every operation');
  }
  return new mongoose.Types.ObjectId(String(organizationId));
}

/**
 * Creates a tenant-scoped repository wrapper around a Mongoose Model.
 * Enforces `organizationId` injection on every query, insert, update, delete, and aggregate.
 */
export function createTenantRepository(Model) {
  return {
    create(organizationId, data, session) {
      const orgId = assertTenantId(organizationId);
      const docData = { ...data, organizationId: orgId };
      if (session) {
        return Model.create([docData], { session }).then((docs) => docs[0]);
      }
      return Model.create(docData);
    },

    findOne(organizationId, filter = {}, options = {}) {
      const orgId = assertTenantId(organizationId);
      const query = Model.findOne({ ...filter, organizationId: orgId });
      if (options.select) query.select(options.select);
      if (options.populate) query.populate(options.populate);
      if (options.session) query.session(options.session);
      if (options.lean) query.lean();
      return query.exec();
    },

    findById(organizationId, id, options = {}) {
      return this.findOne(organizationId, { _id: id }, options);
    },

    find(organizationId, filter = {}, options = {}) {
      const orgId = assertTenantId(organizationId);
      const query = Model.find({ ...filter, organizationId: orgId });
      if (options.select) query.select(options.select);
      if (options.populate) query.populate(options.populate);
      if (options.sort) query.sort(options.sort);
      if (options.skip !== undefined) query.skip(options.skip);
      if (options.limit !== undefined) query.limit(options.limit);
      if (options.session) query.session(options.session);
      if (options.lean) query.lean();
      return query.exec();
    },

    count(organizationId, filter = {}) {
      const orgId = assertTenantId(organizationId);
      return Model.countDocuments({ ...filter, organizationId: orgId }).exec();
    },

    findOneAndUpdate(organizationId, filter, update, options = {}) {
      const orgId = assertTenantId(organizationId);
      return Model.findOneAndUpdate({ ...filter, organizationId: orgId }, update, {
        new: true,
        runValidators: true,
        ...options,
      }).exec();
    },

    deleteOne(organizationId, filter, options = {}) {
      const orgId = assertTenantId(organizationId);
      return Model.deleteOne({ ...filter, organizationId: orgId }, options).exec();
    },

    aggregate(organizationId, pipeline = []) {
      const orgId = assertTenantId(organizationId);
      return Model.aggregate([{ $match: { organizationId: orgId } }, ...pipeline]).exec();
    },
  };
}
