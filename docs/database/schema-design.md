# WorkSphere — Database Schema & Indexing Design

**Database:** MongoDB (Replica Set required for ACID transactions & Change Streams)  
**ODM:** Mongoose  
**Multi-Tenancy Pattern:** Shared collections with required `organizationId` discriminator (see ADR-002)

---

## 1. Data Modeling Principles

1. **Embedding vs. Referencing Rule:**
   - **Embed** bounded, tightly-coupled subdocuments that are always read with the parent and never queried independently (e.g., `organizations.settings`, `tasks.labels[]`, `tasks.subtasks[]` if capped at <= 50 items, or `tasks.assigneeIds[]` capped at <= 25).
   - **Reference** unbounded 1:N relationships to avoid breaching MongoDB's 16MB document limit and triggering expensive document rewrites/index churn (e.g., `comments` -> `taskId`, `messages` -> `channelId`, `tasks` -> `projectId`, `audit_logs` -> `organizationId`).
2. **ESR Indexing Rule (Equality -> Sort -> Range):**
   - For multi-tenant queries, `organizationId` is almost always the first **Equality** predicate.
   - Example: *"Open high-priority tasks in Project P sorted by newest"* -> `{ organizationId: 1, projectId: 1, status: 1, priority: 1, createdAt: -1 }`.
3. **Optimistic Concurrency Control:**
   - Mutable collaborative entities (`tasks`, `projects`, `subscriptions`) include an explicit integer `version` field incremented atomically on every update (`{ _id, organizationId, version } -> $inc: { version: 1 }`).

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : "authenticates via"
    USERS ||--o{ MEMBERSHIPS : "belongs to orgs"
    ORGANIZATIONS ||--o{ MEMBERSHIPS : "has members"
    ORGANIZATIONS ||--o{ INVITATIONS : "sends"
    ORGANIZATIONS ||--|| SUBSCRIPTIONS : "billed under"
    ORGANIZATIONS ||--|| USAGE_METRICS : "metered by"
    ORGANIZATIONS ||--o{ TEAMS : "organizes"
    TEAMS }o--o{ MEMBERSHIPS : "includes"
    ORGANIZATIONS ||--o{ PROJECTS : "owns"
    TEAMS ||--o{ PROJECTS : "assigned to"
    PROJECTS ||--o{ TASKS : "tracks"
    TASKS ||--o{ COMMENTS : "discusses"
    ORGANIZATIONS ||--o{ CHANNELS : "hosts"
    CHANNELS ||--o{ MESSAGES : "contains"
    ORGANIZATIONS ||--o{ ATTACHMENTS : "owns files"
    ORGANIZATIONS ||--o{ NOTIFICATIONS : "delivers"
    ORGANIZATIONS ||--o{ AUDIT_LOGS : "audits"
    OUTBOX_EVENTS }o--|| ORGANIZATIONS : "guarantees events"
```

---

## 3. Collection Specifications

### 3.1 Identity & Tenancy (Global / Cross-Org)

#### `users`
- **Fields:** `_id`, `email` (lowercase, trimmed), `passwordHash`, `name`, `avatarUrl`, `isEmailVerified` (bool), `emailVerificationTokenHash`, `passwordResetTokenHash`, `passwordResetExpiresAt`, `isSuperAdmin` (bool, default `false`), `lastLoginAt`, `createdAt`, `updatedAt`.
- **Indexes:**
  - `{ email: 1 }` — **Unique**
  - `{ name: "text", email: "text" }` — Search (or org-scoped member search via membership join/denormalized name).

#### `sessions` (Refresh Token Rotation & Device Management)
- **Fields:** `_id`, `userId` (ref `users`), `tokenFamilyId` (UUID), `refreshTokenHash` (SHA-256 of opaque token), `userAgent`, `ipAddress`, `isRevoked` (bool), `revokedReason`, `expiresAt`, `lastUsedAt`, `createdAt`.
- **Indexes:**
  - `{ refreshTokenHash: 1 }` — **Unique**
  - `{ userId: 1, isRevoked: 1, expiresAt: 1 }` — Active device listing & logout-all.
  - `{ tokenFamilyId: 1 }` — Reuse-detection revocation (if a rotated token is replayed, revoke the entire family!).
  - `{ expiresAt: 1 }` — **TTL (`expireAfterSeconds: 0`)** for automatic cleanup.

#### `organizations`
- **Fields:** `_id`, `name`, `slug` (URL-safe unique identifier), `ownerId` (ref `users`), `logoUrl`, `settings`: `{ allowPublicProjects, defaultTaskStatuses, allowedFileTypes }`, `status`: `'ACTIVE' | 'SUSPENDED'`, `createdAt`, `updatedAt`.
- **Indexes:**
  - `{ slug: 1 }` — **Unique**
  - `{ ownerId: 1 }`

#### `memberships` (Tenant Authorization Source of Truth)
- **Fields:** `_id`, `organizationId`, `userId`, `role`: `'OWNER' | 'ADMIN' | 'PROJECT_MANAGER' | 'TEAM_LEAD' | 'EMPLOYEE' | 'GUEST'`, `status`: `'ACTIVE' | 'SUSPENDED' | 'REMOVED'`, `invitedBy`, `joinedAt`, `createdAt`, `updatedAt`.
- **Indexes:**
  - `{ organizationId: 1, userId: 1 }` — **Unique Compound** (powers `tenantContext` middleware in O(log N)).
  - `{ userId: 1, status: 1 }` — Powers `GET /users/me/organizations` workspace switcher.
  - `{ organizationId: 1, role: 1, status: 1 }` — Member directory filtering.

#### `invitations`
- **Fields:** `_id`, `organizationId`, `email`, `role`, `projectIds` (optional, for `GUEST`), `tokenHash`, `invitedBy`, `status`: `'PENDING' | 'ACCEPTED' | 'REJECTED' | 'REVOKED'`, `expiresAt`, `createdAt`.
- **Indexes:**
  - `{ tokenHash: 1 }` — **Unique**
  - `{ organizationId: 1, email: 1, status: 1 }`
  - `{ expiresAt: 1 }` — **TTL (`expireAfterSeconds: 0`)**

---

### 3.2 Core Work Management (Tenant-Scoped: Require `organizationId`)

#### `teams`
- **Fields:** `_id`, `organizationId`, `name`, `description`, `leadId` (ref `users`), `memberIds` (`[ObjectId]`, bounded per team), `createdBy`, `createdAt`, `updatedAt`.
- **Indexes:**
  - `{ organizationId: 1, name: 1 }` — **Unique Compound**
  - `{ organizationId: 1, memberIds: 1 }` — Multikey index to find user's teams.

#### `projects`
- **Fields:** `_id`, `organizationId`, `name`, `key` (e.g., `"ENG"`, uppercase, 2–10 chars), `description`, `visibility`: `'PUBLIC' | 'PRIVATE'`, `status`: `'PLANNING' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED'`, `priority`: `'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'`, `managerId`, `teamIds` (`[ObjectId]`), `memberIds` (`[ObjectId]`), `deadline`, `taskSequence` (atomic counter for `ENG-101` keys), `version` (int), `createdAt`, `updatedAt`.
- **Indexes:**
  - `{ organizationId: 1, key: 1 }` — **Unique Compound**
  - `{ organizationId: 1, status: 1, updatedAt: -1 }` — Project list & filtering.
  - `{ organizationId: 1, memberIds: 1 }` — Private/Guest project scoping.
  - `{ name: "text", description: "text", key: "text" }` — Text search (always paired with `organizationId` match).

#### `tasks`
- **Fields:** `_id`, `organizationId`, `projectId`, `taskKey` (e.g., `"ENG-42"`), `parentTaskId` (nullable, for subtasks), `title`, `description`, `status`: `'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE'`, `priority`: `'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'`, `order` (float/lexicographic rank for Kanban drag-and-drop), `assigneeIds` (`[ObjectId]`), `reporterId`, `labels` (`[string]`), `dueDate`, `completedAt`, `attachmentCount` (int), `commentCount` (int), `version` (int, optimistic lock), `createdAt`, `updatedAt`.
- **Indexes:**
  - `{ organizationId: 1, taskKey: 1 }` — **Unique Compound**
  - `{ organizationId: 1, projectId: 1, status: 1, order: 1 }` — Kanban column rendering (ESR).
  - `{ organizationId: 1, assigneeIds: 1, status: 1, dueDate: 1 }` — "My Tasks" dashboard.
  - `{ organizationId: 1, parentTaskId: 1 }` (Partial: `{ parentTaskId: { $type: "objectId" } }`) — Subtasks lookup.
  - `{ organizationId: 1, dueDate: 1 }` (Partial: `{ dueDate: { $type: "date" }, status: { $in: ["TODO", "IN_PROGRESS", "IN_REVIEW"] } }` — MongoDB partial indexes disallow `$ne`) — Overdue task scans.
  - `{ title: "text", description: "text", taskKey: "text" }` — Text search.

#### `comments`
- **Fields:** `_id`, `organizationId`, `projectId`, `taskId`, `authorId`, `body`, `mentions` (`[ObjectId]`), `editedAt`, `deletedAt` (soft delete), `createdAt`, `updatedAt`.
- **Indexes:**
  - `{ organizationId: 1, taskId: 1, createdAt: 1 }` — Chronological task thread.

---

### 3.3 Real-Time Chat, Files & Notifications (Tenant-Scoped)

#### `channels`
- **Fields:** `_id`, `organizationId`, `type`: `'ORG_PUBLIC' | 'ORG_PRIVATE' | 'PROJECT' | 'DM' | 'GROUP_DM'`, `name` (nullable for DMs), `projectId` (nullable), `participantIds` (`[ObjectId]`), `dmKey` (sorted `"u1:u2"` string for 1:1 DM uniqueness), `lastMessageAt`, `createdBy`, `createdAt`.
- **Indexes:**
  - `{ organizationId: 1, dmKey: 1 }` — **Unique Partial** (`dmKey` exists) prevents duplicate 1:1 DM channels under concurrent clicks.
  - `{ organizationId: 1, participantIds: 1, lastMessageAt: -1 }` — Sidebar channel list.
  - `{ organizationId: 1, projectId: 1 }` — Project channel lookup.

#### `messages`
- **Fields:** `_id`, `organizationId`, `channelId`, `senderId`, `clientMessageId` (UUID from client for idempotent send/retry), `content`, `attachments` (`[{ fileId, name, mimeType, sizeBytes }]`), `reactions` (`[{ emoji, userIds: [ObjectId] }]`), `readBy` (`[{ userId, readAt }]` or separate read-cursor field on participant), `editedAt`, `deletedAt`, `createdAt`.
- **Indexes:**
  - `{ organizationId: 1, channelId: 1, clientMessageId: 1 }` — **Unique Partial** (`clientMessageId` exists) for idempotency.
  - `{ organizationId: 1, channelId: 1, _id: -1 }` — **Cursor-based infinite scroll** (`_id < cursor`).
  - `{ content: "text" }` — Message search.

#### `attachments`
- **Fields:** `_id`, `organizationId`, `uploadedBy`, `entityType`: `'AVATAR' | 'PROJECT' | 'TASK' | 'MESSAGE'`, `entityId`, `s3Key`, `originalName`, `mimeType`, `sizeBytes`, `status`: `'PENDING' | 'READY' | 'DELETED'`, `createdAt`.
- **Indexes:**
  - `{ s3Key: 1 }` — **Unique**
  - `{ organizationId: 1, entityType: 1, entityId: 1, status: 1 }`
  - `{ status: 1, createdAt: 1 }` — Orphan `PENDING` cleanup cron.

#### `notifications`
- **Fields:** `_id`, `organizationId`, `recipientId`, `type`: `'TASK_ASSIGNED' | 'MENTION' | 'INVITE' | 'PROJECT_UPDATE' | 'MESSAGE'`, `title`, `body`, `resource`: `{ entityType, entityId, projectId }`, `isRead` (bool), `readAt`, `dedupeKey` (unique idempotency key per recipient), `createdAt`.
- **Indexes:**
  - `{ organizationId: 1, recipientId: 1, isRead: 1, createdAt: -1 }` — Notification bell & unread badge count.
  - `{ dedupeKey: 1 }` — **Unique Sparse** (prevents duplicate notifications on BullMQ retry).

---

### 3.4 Audit, Outbox & SaaS Billing

#### `audit_logs` (Immutable Append-Only)
- **Fields:** `_id`, `organizationId`, `actorId`, `actorRole`, `action` (e.g., `'member.role_updated'`, `'task.deleted'`), `entityType`, `entityId`, `metadata` (before/after diff summary), `ipAddress`, `requestId`, `createdAt`.
- **Indexes:**
  - `{ organizationId: 1, createdAt: -1 }` — Audit feed.
  - `{ organizationId: 1, entityType: 1, entityId: 1, createdAt: -1 }` — Entity history.
  - `{ organizationId: 1, actorId: 1, createdAt: -1 }` — User activity filter.

#### `outbox_events`
- **Fields:** `_id`, `organizationId`, `eventType`, `payload` (JSON), `status`: `'PENDING' | 'PUBLISHED' | 'FAILED'`, `attempts` (int), `lastError`, `publishedAt`, `createdAt`.
- **Indexes:**
  - `{ status: 1, createdAt: 1 }` — Relay worker polling index.
  - `{ publishedAt: 1 }` — **TTL (`expireAfterSeconds: 604800`)** auto-purges published events after 7 days.

#### `subscriptions` & `usage_metrics`
- `subscriptions`: `_id`, `organizationId` (unique), `plan`: `'FREE' | 'PRO' | 'ENTERPRISE'`, `status`: `'ACTIVE' | 'PAST_DUE' | 'CANCELED'`, `providerCustomerId`, `providerSubscriptionId`, `currentPeriodEnd`, `processedWebhookEventIds` (or separate `webhook_events` collection with unique `{ eventId: 1 }` + TTL), `version`.
- `usage_metrics`: `_id`, `organizationId` (unique), `activeSeats` (int), `projectCount` (int), `storageBytes` (int), `updatedAt`.
