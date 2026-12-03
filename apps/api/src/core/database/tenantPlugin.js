import mongoose from 'mongoose';

const GUARDED_QUERY_HOOKS = [
  'find',
  'findOne',
  'countDocuments',
  'findOneAndUpdate',
  'findOneAndDelete',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
];

function isConcreteTenantId(value) {
  if (!value) return false;
  if (typeof value === 'string') return mongoose.Types.ObjectId.isValid(value);
  if (value instanceof mongoose.Types.ObjectId) return true;
  return false;
}

/**
 * Mongoose plugin enforcing fail-closed multi-tenant isolation at the ODM layer.
 * Every query/aggregation on a tenant-scoped model MUST include a concrete
 * `organizationId` filter unless `{ bypassTenantGuard: true }` is explicitly passed.
 */
export function tenantIsolationPlugin(schema) {
  schema.add({
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
  });

  for (const hook of GUARDED_QUERY_HOOKS) {
    schema.pre(hook, function enforceTenantFilter() {
      const options = this.getOptions ? this.getOptions() : this.options;
      if (options?.bypassTenantGuard === true) {
        return;
      }

      const filter = this.getFilter ? this.getFilter() : {};
      if (!isConcreteTenantId(filter?.organizationId)) {
        throw new Error(
          `[TenantGuard] Blocked "${hook}" on "${this.model?.modelName || 'Unknown'}": missing concrete organizationId`
        );
      }
    });
  }

  schema.pre('aggregate', function enforceTenantAggregate() {
    if (this.options?.bypassTenantGuard === true) {
      return;
    }

    const firstStage = this.pipeline()?.[0];
    if (!firstStage?.$match || !isConcreteTenantId(firstStage.$match.organizationId)) {
      throw new Error(
        `[TenantGuard] Blocked "aggregate" on "${this._model?.modelName || 'Unknown'}": pipeline must start with $match containing concrete organizationId`
      );
    }
  });
}
