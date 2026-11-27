# WorkSphere — System Architecture & Failure Modes

**Status:** Approved Baseline (Phase 1 — Milestone 1.2)

---

## 1. High-Level Request & Data Flows

### 1.1 HTTP API Request Pipeline (Express Modular Monolith)

Every incoming API request passes through a deterministic middleware pipeline before touching business logic:

```mermaid
flowchart LR
    Req["HTTPS Request"] --> Nginx["Nginx (TLS, Rate Limit, Proxy)"]
    Nginx --> ReqId["1. requestId + Pino Logger"]
    ReqId --> Sec["2. Helmet, CORS, Body Limit, NoSQL Sanitize"]
    Sec --> Rate["3. Redis Rate Limiter (IP / User / Tenant)"]
    Rate --> Auth["4. authenticate (Verify Access JWT)"]
    Auth --> Tenant["5. tenantContext (Verify Membership in :orgId)"]
    Tenant --> RBAC["6. requirePermission + Resource Scope"]
    RBAC --> Val["7. Zod DTO Validation"]
    Val --> Ctrl["8. Controller -> Service -> TenantRepository"]
    Ctrl --> DB[("MongoDB / Redis")]
    Ctrl -.->|"On throw"| Err["Global Error Handler (Normalized JSON + Sentry)"]
```

**Why this exact order matters:**
1. **`requestId` first:** Even rate-limited (`429`) or malformed (`400`) requests get logged with a traceable `X-Request-Id`.
2. **Security & size limits before parsing:** Reject oversized JSON bodies early to protect Node.js heap memory.
3. **`authenticate` before `tenantContext`:** You cannot verify org membership without a trusted `userId` (`req.user.id`).
4. **`tenantContext` before `requirePermission`:** Permissions depend on the user's live `Membership.role` in `:orgId`.
5. **Zod validation before Controller:** Controllers and Services never receive untrusted `req.body` shapes or MongoDB `$` operators.

---

### 1.2 Real-Time Collaboration Flow (Socket.IO + Redis Adapter)

```mermaid
sequenceDiagram
    participant C1 as Client 1 (Nginx -> API-1)
    participant API1 as Express/Socket API-1
    participant Redis as Redis (Pub/Sub + Presence)
    participant API2 as Express/Socket API-2
    participant C2 as Client 2 (Nginx -> API-2)

    C1->>API1: Connect WSS + Access JWT
    API1->>API1: Verify JWT & active Session
    API1->>Redis: SADD presence:org:<orgId>:user:<u1> <socketId>
    C1->>API1: emit("channel:join", { orgId, channelId })
    API1->>API1: Verify Membership & Channel access in MongoDB
    API1->>API1: socket.join("org:<orgId>:channel:<channelId>")
    C1->>API1: emit("message:send", { orgId, channelId, content, clientMsgId })
    API1->>API1: Persist Message in MongoDB (idempotent on clientMsgId)
    API1->>Redis: PUBLISH room broadcast via @socket.io/redis-adapter
    Redis->>API2: Deliver broadcast to subscribers
    API2->>C2: emit("message:created", message)
```

**Key Engineering Decisions:**
- **Sticky Sessions at Nginx (`ip_hash` or cookie):** Socket.IO starts with HTTP long-polling before upgrading to WebSocket. Without sticky sessions, the second polling request may hit API-2, which doesn't know API-1's handshake `sid`, causing `400 Session ID unknown`.
- **Persistence before Broadcast:** A chat message is saved to MongoDB *before* broadcasting over Socket.IO. That way, clients never display phantom messages that failed to persist, and reconnects can fetch missed messages via cursor pagination.

---

### 1.3 Reliable Background Processing (Transactional Outbox + BullMQ)

```mermaid
flowchart LR
    Svc["Domain Service (e.g., Task / Membership)"] -->|"1. MongoDB ACID Transaction"| Tx[("Domain Collection + outbox_events")]
    Relay["Outbox Relay Worker (Poll / Change Stream)"] -->|"2. Read PENDING events"| Tx
    Relay -->|"3. Enqueue (jobId = outbox._id)"| Q["Redis (BullMQ Queues)"]
    Q --> W1["Email Worker"]
    Q --> W2["Notification Worker"]
    Q --> W3["Audit Log Worker"]
    Q --> W4["Analytics Worker"]
    W1 -.->|"Max retries exhausted"| DLQ["Dead-Letter Queue / Alert"]
```

**Why Outbox instead of calling `queue.add()` directly after `model.save()`?**
If MongoDB commits `task.save()` and Redis experiences a 2-second network blip (or the Node container restarts) before `queue.add()`, the task exists but the audit log and assignment notification are **lost forever**. Writing the `OutboxEvent` inside the *same* MongoDB transaction guarantees **at-least-once event publishing**. Using `jobId = outboxEvent._id` plus idempotent consumers turns at-least-once delivery into **effectively-once business state**.

---

### 1.4 Direct-to-S3 File Flow

1. Client calls `POST /api/v1/orgs/:orgId/files/presign-upload` with `{ filename, mimeType, sizeBytes, entityType, entityId }`.
2. API validates RBAC, MIME allowlist, max file size, and org storage quota (`usage_metrics`).
3. API creates `Attachment` (`status: "PENDING"`, `s3Key: "orgs/<orgId>/<uuid>-<safeName>"`) and signs a 60-second S3 Presigned `PUT` URL (locking `Content-Type` and `Content-Length` conditions).
4. Client uploads binary **directly to S3** (zero Express RAM/event-loop impact).
5. Client calls `POST /api/v1/orgs/:orgId/files/:fileId/confirm`.
6. API calls S3 `HeadObject` to verify the file exists and its actual byte size matches quota, updates `Attachment.status = "READY"`, and increments `usage_metrics.storageBytes` atomically.
7. A scheduled BullMQ cron job sweeps `PENDING` attachments older than 1 hour and deletes any orphaned S3 objects.

---

## 2. Failure-Mode & Resilience Matrix

| Failure Scenario | Blast Radius | System Behavior & Recovery |
| :--- | :--- | :--- |
| **Redis (Cache) Unavailable** | Elevated DB latency | Cache wrapper catches Redis errors/timeouts (`maxRetriesPerRequest: 1`, `connectTimeout: 500ms` for cache client), logs warning, and **falls back to MongoDB** for reads and membership lookups. |
| **Redis (Queue/Adapter) Unavailable** | Delayed async jobs & cross-node WS fanout | Critical domain writes + `outbox_events` still succeed in MongoDB. Once Redis recovers, Outbox Relay flushes all pending events into BullMQ automatically. |
| **MongoDB Primary Step-Down** | Brief write pause (5–15s) | Replica Set elects new Primary. Mongoose retries/buffers within `serverSelectionTimeoutMS`; API returns `503 Service Unavailable` with `Retry-After` if exceeded. |
| **API Instance Crash / Deploy** | Clients connected to that node | Nginx health check (`/health/ready`) stops routing new HTTP traffic; `SIGTERM` drains active requests for up to 15s. Socket clients auto-reconnect with jittered exponential backoff. |
| **Worker Crash Mid-Job** | In-flight background job | BullMQ lock expires after `lockDuration`; job returns to `wait` and retries with exponential backoff (`1s, 4s, 16s...`). After `attempts: 5`, moves to failed/DLQ for inspection. |
| **Slow / Hung S3 Presign or Confirm** | File attachment flow only | AWS SDK configured with strict 3s request timeout; does not affect tasks, auth, or chat. |
