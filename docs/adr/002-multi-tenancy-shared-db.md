# ADR-002: Shared Database, Shared Collections with `organizationId` Multi-Tenancy

- **Date:** 2026-11-26
- **Status:** Accepted
- **Deciders:** WorkSphere Architecture Team

## Context

WorkSphere must support thousands of organizations and hundreds of thousands of users while guaranteeing strict tenant isolation so Organization A can never read, modify, or infer Organization B's data.

We use MongoDB (Mongoose) as our primary operational datastore. Unlike PostgreSQL, MongoDB does not provide native Row-Level Security (RLS) policies at the query engine level.

## Decision

We will implement the **Shared Database, Shared Collections (Discriminator Column)** pattern:
- Every tenant-owned collection carries a required, indexed `organizationId: ObjectId` field.
- All tenant-scoped compound indexes lead with `{ organizationId: 1, ... }`.
- Tenant identity is **never** accepted as proof of authorization from request bodies or arbitrary parameters; it is resolved per request by `tenantContext` middleware verifying `(req.user.id, requestedOrgId)` against the `memberships` collection.
- All data access for tenant-scoped models must pass through a `TenantRepository` bound to `req.tenant.organizationId`, backed by a Mongoose fail-closed plugin that throws if any query/aggregation lacks `organizationId`.

## Alternatives Considered

1. **Database-per-Tenant:** Rejected for our scale target. Managing 5,000+ separate MongoDB databases causes connection pool exhaustion on Node.js workers, multiplies memory overhead for WiredTiger caches, and turns zero-downtime index/schema migrations into a brittle fleet-management problem. (Note: Large Enterprise tenants requiring physical isolation could be routed to dedicated clusters later via a tenant-routing table without changing domain logic.)
2. **Collection-per-Tenant (`org123_tasks`):** Rejected. Creates thousands of collection namespaces, complicates Mongoose model registration, and breaks cross-workspace queries for users belonging to multiple organizations.

## Consequences

- **Positive:**
  - Efficient MongoDB connection pooling and RAM utilization across all tenants.
  - Seamless support for multi-org users (switching workspaces without re-authenticating or reconnecting DB pools).
  - Simple index management and platform-wide schema evolution.
- **Negative / Risks Mitigated:**
  - **Risk of forgotten filter (Data Leak):** Mitigated via `TenantRepository` + Mongoose fail-closed query hook + mandatory cross-tenant integration tests in CI.
  - **Noisy Neighbor Risk:** One large tenant running heavy exports or bursts could saturate DB/API capacity. Mitigated via per-tenant rate limiting in Redis, strict pagination limits, ESR-optimized compound indexes, and background offloading via BullMQ.
