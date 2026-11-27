# WorkSphere — API v1 & Real-Time Contract

**Base URL:** `/api/v1`  
**Content-Type:** `application/json`  
**Tenant Scoping:** Explicit path parameter `/api/v1/orgs/:orgId/...` for all workspace-scoped resources.

---

## 1. Standard Response & Error Envelopes

### Success Response
```json
{
  "success": true,
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 142
  },
  "requestId": "req_01J..."
}
```

### Error Response
```json
{
  "success": false,
  "error": {
    "code": "CONFLICT_STALE_VERSION",
    "message": "Task was modified by another user. Refresh and retry.",
    "details": { "currentVersion": 4 }
  },
  "requestId": "req_01J..."
}
```

### Pagination Standards
- **Offset Pagination (`?page=1&limit=20`, max `limit=100`):** Used for bounded administrative lists (members, teams, projects).
- **Cursor Pagination (`?cursor=<lastId>&limit=50`):** Used for high-volume append-only streams (`messages`, `audit-logs`, `notifications`) so concurrent inserts never cause duplicate or skipped items across pages.

---

## 2. REST API Endpoints by Module

### Module 1: Auth & User Profile (Global Scope)
| Method | Endpoint | Auth | Notes |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/register` | Public | Creates user, sends verification email via queue |
| `POST` | `/auth/verify-email` | Public | Verifies email token |
| `POST` | `/auth/login` | Public | Issues Access JWT + `HttpOnly` Refresh Cookie |
| `POST` | `/auth/refresh` | Cookie | Rotates refresh token; detects family reuse |
| `POST` | `/auth/logout` | JWT | Revokes current session + clears cookie |
| `POST` | `/auth/forgot-password` | Public | Enqueues password reset email |
| `POST` | `/auth/reset-password` | Public | Validates reset token, revokes all active sessions |
| `GET` | `/auth/sessions` | JWT | Lists active devices/sessions |
| `DELETE` | `/auth/sessions/:sessionId` | JWT | Revokes specific device session |
| `GET` | `/users/me` | JWT | Current user profile |
| `PATCH` | `/users/me` | JWT | Update profile name / avatar |
| `GET` | `/users/me/organizations` | JWT | List workspaces where user holds active membership |

### Module 2: Organizations, Invitations & Memberships
| Method | Endpoint | Permission | Notes |
| :--- | :--- | :--- | :--- |
| `POST` | `/orgs` | JWT | Creates org + Owner membership + Free subscription (Transaction) |
| `POST` | `/orgs/invitations/accept` | JWT | Accepts invite token -> creates Membership |
| `GET` | `/orgs/:orgId` | Member | Org overview & settings |
| `PATCH` | `/orgs/:orgId` | `org:update_settings` | Updates org name/settings |
| `DELETE` | `/orgs/:orgId` | `org:delete` | Soft/hard deletes org |
| `GET` | `/orgs/:orgId/members` | `member:read_directory` | Paginated, searchable member list |
| `POST` | `/orgs/:orgId/invitations` | `member:invite` | Enforces plan seat quota; queues email |
| `PATCH` | `/orgs/:orgId/members/:userId/role` | `org:update_settings` | Updates role + invalidates Redis tenant cache + Outbox audit |
| `DELETE` | `/orgs/:orgId/members/:userId` | `member:remove` | Removes member + invalidates cache + Outbox audit |

### Module 3 & 4: Teams & Projects (`/orgs/:orgId/...`)
| Method | Endpoint | Permission | Notes |
| :--- | :--- | :--- | :--- |
| `POST` | `/orgs/:orgId/teams` | `team:create` | Create team |
| `GET` | `/orgs/:orgId/teams` | `member:read_directory` | List teams |
| `PATCH` | `/orgs/:orgId/teams/:teamId/members` | `team:manage` | Add/remove members or assign lead |
| `POST` | `/orgs/:orgId/projects` | `project:create` | Enforces plan project quota |
| `GET` | `/orgs/:orgId/projects` | `project:read` | Filters `PUBLIC` + assigned `PRIVATE` (Guests: assigned only) |
| `GET` | `/orgs/:orgId/projects/:projectId` | `project:read` | Project detail + resource scope check |
| `PATCH` | `/orgs/:orgId/projects/:projectId` | `project:update` | Supports optimistic lock `version` |
| `POST` | `/orgs/:orgId/projects/:projectId/archive` | `project:archive` | Archives project |

### Module 5: Tasks & Comments (`/orgs/:orgId/...`)
| Method | Endpoint | Permission | Notes |
| :--- | :--- | :--- | :--- |
| `POST` | `/orgs/:orgId/projects/:projectId/tasks` | `task:create` | Atomic `taskSequence` increment + Outbox event; `Idempotency-Key` supported |
| `GET` | `/orgs/:orgId/projects/:projectId/tasks` | `project:read` | Filter by status, priority, assignee, label; sorted for Kanban |
| `GET` | `/orgs/:orgId/tasks/:taskId` | `project:read` | Task details + subtasks |
| `PATCH` | `/orgs/:orgId/tasks/:taskId` | `task:update` | **Requires `version` in body** -> `409 Conflict` if stale |
| `PATCH` | `/orgs/:orgId/tasks/bulk` | `task:bulk_update` | Batch status/assignee updates inside transaction |
| `DELETE` | `/orgs/:orgId/tasks/:taskId` | `task:delete` | Deletes task + Outbox audit |
| `POST` | `/orgs/:orgId/tasks/:taskId/comments` | `task:update` | Adds comment + triggers `@mention` notifications |
| `GET` | `/orgs/:orgId/tasks/:taskId/comments` | `project:read` | Paginated comments |

### Module 6, 7, 8: Chat History, Notifications & Files (`/orgs/:orgId/...`)
| Method | Endpoint | Permission | Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/orgs/:orgId/channels` | Member | Lists accessible org/project/DM channels |
| `POST` | `/orgs/:orgId/channels` | `channel:create_public` / Member (DM) | Creates channel or idempotent 1:1 DM |
| `GET` | `/orgs/:orgId/channels/:channelId/messages` | Channel Participant | **Cursor-paginated** message history |
| `GET` | `/orgs/:orgId/notifications` | Member | Cursor-paginated user notifications |
| `PATCH` | `/orgs/:orgId/notifications/read` | Member | Mark one or all notifications read |
| `POST` | `/orgs/:orgId/files/presign-upload` | `file:upload` | Checks MIME, size, storage quota -> returns S3 `PUT` URL |
| `POST` | `/orgs/:orgId/files/:fileId/confirm` | `file:upload` | `HeadObject` verification -> marks `READY` |
| `GET` | `/orgs/:orgId/files/:fileId/download-url` | `file:download` | Verifies entity access -> returns 60s S3 `GET` URL |
| `DELETE` | `/orgs/:orgId/files/:fileId` | Uploader / Admin | Deletes S3 object + decrements storage usage |

### Module 9, 10, 11, 12: Audit, Analytics, Search & Billing
| Method | Endpoint | Permission | Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/orgs/:orgId/audit-logs` | `audit:read` | Cursor-paginated, filterable by actor/action/entity |
| `GET` | `/orgs/:orgId/analytics/overview` | `analytics:read_org` | Redis cache-aside + MongoDB aggregation |
| `GET` | `/orgs/:orgId/analytics/projects/:projectId` | `analytics:read_team` | Project velocity, overdue & completion breakdown |
| `GET` | `/orgs/:orgId/search` | Member | `?q=...&types=tasks,projects,messages` (resource-scoped) |
| `GET` | `/orgs/:orgId/billing/subscription` | `billing:manage` | Current plan, seat/storage usage vs limits |
| `POST` | `/orgs/:orgId/billing/checkout` | `billing:manage` | Initiates sandbox checkout session |
| `POST` | `/webhooks/billing` | Signature Verify | Public webhook endpoint verified via HMAC signature + idempotent event ID |

---

## 3. Socket.IO Real-Time Contract

- **Handshake Auth:** Client connects with `auth: { token: accessJwt }`. Server verifies JWT and binds `socket.data.userId`.
- **Room Conventions:**
  - `org:{orgId}:user:{userId}` (Personal notifications & forced logout)
  - `org:{orgId}:presence` (Org-wide online/offline updates)
  - `org:{orgId}:channel:{channelId}` (Chat messages, typing, reactions)
- **Client -> Server Events (with Ack callbacks):**
  - `workspace:join` `{ orgId }` -> verifies active membership
  - `channel:join` `{ orgId, channelId }` -> verifies channel access
  - `message:send` `{ orgId, channelId, clientMessageId, content, attachmentIds }`
  - `message:typing` `{ orgId, channelId, isTyping }`
  - `message:react` `{ orgId, channelId, messageId, emoji }`
  - `channel:read` `{ orgId, channelId, lastReadMessageId }`
- **Server -> Client Events:**
  - `message:created`, `message:updated`, `message:deleted`
  - `typing:update`, `presence:update`, `reaction:updated`, `read:updated`
  - `notification:created`
