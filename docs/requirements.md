# WorkSphere — Software Requirements & Tenant Isolation Specification

**Status:** Draft (Phase 1 — Milestone 1.1)  
**Target Architecture:** Multi-Tenant Modular Monolith (MERN + Redis + BullMQ + S3 + Nginx)

---

## 1. System Purpose & Scope

**WorkSphere** is a multi-tenant B2B SaaS workspace platform combining structured project/task execution (Jira), real-time team communication (Slack), and shared workspace knowledge/activity tracking (Notion).

Each registered company (**Organization / Tenant**) operates inside an isolated logical workspace. A single **User** identity may belong to multiple organizations with independent roles and permissions in each.

---

## 2. User Roles & Permission Model (RBAC + PBAC)

### 2.1 Role Hierarchy & Scope

WorkSphere separates **Platform-level identity** from **Tenant-level membership**:

| Role | Scope | Description |
| :--- | :--- | :--- |
| **Platform Super Admin** | Platform-wide (`User.isSuperAdmin`) | Operates the SaaS platform (tenant suspension, abuse investigation, global metrics). Does **not** bypass tenant audit logging. |
| **Organization Owner** | Organization | Full control over the workspace, including billing, plan changes, ownership transfer, and organization deletion. |
| **Organization Admin** | Organization | Manages members, invitations, roles (below Owner), teams, org settings, and audit log viewing. |
| **Project Manager** | Organization / Project | Creates and manages projects, assigns project members/teams, sets deadlines, archives projects, views project analytics. |
| **Team Lead** | Team / Project | Manages assigned team roster, assigns/reviews tasks within their teams/projects, moderates team channels. |
| **Employee** | Organization | Standard workspace member: creates/updates assigned or team tasks, comments, uploads files, participates in channels/DMs. |
| **Guest** | Scoped Project / Channel | Restricted external collaborator (e.g., client/contractor). Can view and comment/message **only** in explicitly assigned projects/channels; cannot view org member directory or org-wide analytics. |

### 2.2 Permission-Based Access Control (PBAC) Matrix

Instead of hardcoding `if (role === 'ADMIN')` inside controllers, routes require **granular permissions** (`resource:action`). Roles resolve to a permission set:

| Permission | Owner | Admin | Project Manager | Team Lead | Employee | Guest |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `org:delete` / `billing:manage` | Yes | No | No | No | No | No |
| `org:update_settings` | Yes | Yes | No | No | No | No |
| `member:invite` / `member:remove` | Yes | Yes | No | No | No | No |
| `member:read_directory` | Yes | Yes | Yes | Yes | Yes | No |
| `audit:read` | Yes | Yes | No | No | No | No |
| `team:create` / `team:manage` | Yes | Yes | Yes | Own Team | No | No |
| `project:create` / `project:archive` | Yes | Yes | Yes | No | No | No |
| `project:update` / `project:manage_members` | Yes | Yes | Assigned | No | No | No |
| `project:read` | Yes | Yes | Yes | Assigned/Public | Assigned/Public | Assigned Only |
| `task:create` / `task:update` | Yes | Yes | Yes | Yes | Yes | Assigned Project |
| `task:delete` | Yes | Yes | Yes | Team Tasks | Own Created | No |
| `task:bulk_update` | Yes | Yes | Yes | Team Tasks | No | No |
| `channel:create_public` | Yes | Yes | Yes | Yes | No | No |
| `message:send` | Yes | Yes | Yes | Yes | Yes | Assigned Channel |
| `file:upload` / `file:download` | Yes | Yes | Yes | Yes | Yes | Assigned Scope |
| `analytics:read_org` | Yes | Yes | Yes | No | No | No |
| `analytics:read_team` | Yes | Yes | Yes | Own Team | No | No |

> **Architectural Rule:** For `Guest` (and optionally private projects), **RBAC alone is insufficient**—authorization must also verify **resource-level access** (e.g., `userId` is in `project.memberIds` or `channel.participantIds`).

---

## 3. Functional Requirements by Module

- **M1 — Authentication & User Management:** Registration, email verification, password reset, Argon2/bcrypt hashing, short-lived JWT access tokens + rotating opaque refresh tokens (`HttpOnly` cookie), multi-device session listing and revocation, profile & avatar management.
- **M2 — Multi-Tenancy:** Org creation/registration, workspace switching, email invitations (accept/reject/expire), membership management, org-level settings, strict tenant isolation.
- **M3 — Organization & Team Management:** Team creation, team lead assignment, member roster management, team activity feed, paginated member search.
- **M4 — Project Management:** Project CRUD, archival, manager/team assignment, deadlines, priority/status lifecycle, timeline/activity feed, filtered search.
- **M5 — Task Management:** Tasks & subtasks, multi-assignee support, priority/status/labels/due dates, Kanban board ordering, comments, attachments, bulk updates, optimistic concurrency control (`version`).
- **M6 — Real-Time Chat:** Org channels, project channels, 1:1 DMs, group conversations, cursor-paginated history, edit/delete, reactions, typing indicators, read receipts, Redis-backed online presence.
- **M7 — Notifications:** In-app notification center + async email notifications (BullMQ) for assignments, mentions, invites, project updates; per-user preferences; read/unread tracking.
- **M8 — File & Attachment Management:** Direct-to-S3 uploads via presigned `PUT` URLs, authorized downloads via short-lived presigned `GET` URLs, MIME/size validation, orphan upload cleanup, storage quota enforcement.
- **M9 — Activity & Audit System:** Immutable audit trail for auth events, role/permission changes, admin actions, project/task mutations; guaranteed delivery via **Transactional Outbox**.
- **M10 — Analytics & Dashboard:** Org overview (users, active users, projects, completed/pending/overdue tasks), team productivity, project progress, cached via Redis + background refresh.
- **M11 — Search:** Tenant-scoped search across users, projects, tasks, and messages using MongoDB text & compound indexes.
- **M12 — SaaS Subscription & Billing:** Free / Pro / Enterprise plans, seat & storage quota enforcement, usage metering, sandbox payment provider webhook handling with idempotency.

---

## 4. Non-Functional Requirements (NFRs)

| Category | Requirement | Target / Mechanism |
| :--- | :--- | :--- |
| **Performance (API Latency)** | Standard authenticated reads (`GET /tasks`, `GET /projects`) | `p50 < 40ms`, `p95 < 150ms`, `p99 < 300ms` under nominal load |
| **Performance (Dashboards)** | Analytics aggregation endpoints (cached) | `p95 < 100ms` (cache hit); `< 600ms` (cold aggregation) |
| **Real-Time Latency** | Socket.IO message delivery across instances | `< 150ms` end-to-end propagation via Redis Adapter |
| **Scalability** | Stateless API tier + horizontal WebSockets | Support 2+ Express instances behind Nginx; tested up to 500–1,000 concurrent virtual users in k6 |
| **Availability & Resilience** | Graceful degradation if non-critical infra degrades | Cache Redis outage falls back to MongoDB; graceful `SIGTERM` connection draining |
| **Data Consistency** | Concurrent task updates & critical side effects | Optimistic locking (`409 Conflict` on stale version); MongoDB ACID transactions + Outbox for audit/billing |
| **Security** | Zero cross-tenant leakage; OWASP API Top 10 coverage | Fail-closed `TenantRepository`, rate limiting, Zod validation, NoSQL injection sanitization, `HttpOnly` refresh cookies |
| **Observability** | Traceable production telemetry | 100% requests carry `X-Request-Id`; structured Pino JSON logs; Prometheus metrics + Grafana + Sentry |

---

## 5. Core Use Cases (Happy Path + Edge Cases)

### UC-1: Organization Registration & Workspace Switching
- **Flow:** User logs in -> receives short-lived access JWT (identity only: `sub`, `sid`, `isSuperAdmin`) + `HttpOnly` refresh cookie -> UI fetches `GET /api/v1/users/me/organizations` -> User selects Org B -> Client routes all tenant-scoped API calls to `/api/v1/orgs/:orgB_id/...` (and opens Org B socket rooms).
- **Why path-based `:orgId` and why no roles inside the JWT?** Path-based `/api/v1/orgs/:orgId/...` makes tenant context unambiguous in browser network logs, Pino logs, and Nginx/Prometheus route metrics. Meanwhile, keeping roles out of the JWT avoids token bloat and stale permissions: the JWT proves *who you are*, while `tenantContext` middleware resolves *your live membership & permissions* in `:orgId` (cached in Redis with immediate invalidation on role change/removal).

### UC-1B: Project Visibility (`PUBLIC` vs `PRIVATE`)
- **Rule:** Projects inside an org have `visibility: 'PUBLIC' | 'PRIVATE'`. `Employee` and above can view all `PUBLIC` projects in their org, plus `PRIVATE` projects they are assigned to (directly or via team). `Guest` users can view **only** projects they are explicitly assigned to, regardless of visibility.

### UC-2: Concurrent Kanban Task Update
- **Flow:** Alice and Bob both open Task #42 (`version: 3`). Alice moves status to `IN_PROGRESS` (`version: 3 -> 4`). Bob tries to change priority while still holding `version: 3`.
- **Expected Result:** Backend executes `findOneAndUpdate({ _id, organizationId, version: 3 }, { $set: {...}, $inc: { version: 1 } })`. Bob's update matches 0 documents and receives `409 Conflict` with the latest task state so his UI can merge/refresh rather than silently overwriting Alice's status change.

### UC-3: Direct-to-S3 File Attachment
- **Flow:** Client calls `POST /files/presign-upload` with `{ filename, mimeType, sizeBytes, entityType, entityId }` -> API checks RBAC, MIME allowlist, size limit, and org storage quota -> API creates `Attachment` (`status: 'PENDING'`) and returns a 60s Presigned `PUT` URL -> Browser uploads directly to S3 -> Client calls `POST /files/:id/confirm` -> API verifies object existence/size in S3 (`HeadObject`) and marks `status: 'READY'`.

### UC-4: Critical Action with Guaranteed Audit Log (Outbox)
- **Flow:** Owner removes Admin from Org -> Inside a single MongoDB transaction (`session.withTransaction`), API deletes/deactivates `Membership`, invalidates user sessions/cache, and inserts an `OutboxEvent` (`member.removed`). Background worker polls/processes outbox -> writes immutable `AuditLog` + dispatches notification email idempotently.

---

## 6. Tenant Isolation Strategy & Threat Matrix

Every tenant-owned document includes `organizationId: ObjectId`. Defense is enforced across **five layers**:

1. **Authentication Layer:** Verifies cryptographic JWT signature & active session.
2. **Tenant Context Middleware:** Reads requested `organizationId` (from route/header), queries `Membership` for `(userId, organizationId)` where `status === 'ACTIVE'`. Fails closed with `403 Forbidden` if absent.
3. **Permission & Scope Middleware:** Checks `req.tenant.permissions.includes(requiredPermission)` plus resource-level membership for `Guest` / private resources.
4. **Repository Guardrail (`TenantRepository`):** All tenant-scoped DB queries must go through a context-bound repository that automatically injects `organizationId` into filters and aggregation `$match` stages. A Mongoose plugin rejects any query on a tenant-scoped model that lacks `organizationId`.
5. **External Boundary Guardrails:**
   - **S3 Keys:** Prefixed by `orgs/<organizationId>/...`; presigned URLs only issued after DB ownership verification.
   - **Socket.IO Rooms:** Prefixed by `org:<organizationId>:channel:<channelId>`; room join handler validates org membership before `socket.join()`.
   - **Redis Keys:** Prefixed by `ws:<organizationId>:...` to prevent cross-tenant cache collisions.

### Tenant Threat Matrix

| Attack Vector | Example | Mitigation |
| :--- | :--- | :--- |
| **IDOR via Resource ID** | User in Org A calls `GET /tasks/<orgB_taskId>` | Query filters by `{ _id: taskId, organizationId: req.tenant.organizationId }` -> returns `404` (never leaks existence). |
| **Header / Payload Spoofing** | Attacker sends `{ organizationId: "<orgB>" }` in `POST /tasks` body | Input DTO strips/ignores `organizationId`; service sets `organizationId` exclusively from verified `req.tenant.organizationId`. |
| **NoSQL Operator Injection** | Attacker passes `?status[$ne]=ARCHIVED` or `{ organizationId: { $ne: null } }` | Zod validates exact primitive types; Express sanitizer rejects keys starting with `$` or containing `.`. |
| **WebSocket Room Hijacking** | Attacker emits `channel:join` with Org B's `channelId` | Socket auth middleware binds `userId`; `channel:join` verifies `Membership` + `Channel.organizationId` in DB before joining room. |
| **Search / Aggregation Leak** | `$lookup` or `$text` search returns documents from Org B | Every `$text` query and `$lookup` pipeline includes `organizationId` as the first `$match` predicate. |
| **S3 URL Guessing / Reuse** | User guesses another org's file path | Bucket is 100% private; keys use UUIDs (`orgs/{orgId}/{uuid}-{safeName}`); access requires short-lived presigned URL after RBAC check. |
