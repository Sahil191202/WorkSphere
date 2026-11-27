# ADR-001: Start with a Modular Monolith and Separate Worker Entrypoint

- **Date:** 2026-11-26
- **Status:** Accepted
- **Deciders:** WorkSphere Architecture Team

## Context

WorkSphere encompasses 12 distinct functional domains (Auth, Multi-Tenancy, Teams, Projects, Tasks, Real-Time Chat, Notifications, Files, Audit, Analytics, Search, and Billing). A common temptation in system design is to split these immediately into independent microservices communicating over HTTP/gRPC or Kafka.

## Decision

We will build WorkSphere as a **Modular Monolith** (`apps/api`) with strict internal module boundaries, deployed as two independent runtime processes from the same codebase:
1. **API Process (`server.js`):** Handles synchronous HTTP REST APIs and WebSocket connections (horizontally scaled behind Nginx).
2. **Worker Process (`worker.js`):** Executes asynchronous BullMQ background jobs (emails, notifications, outbox relay, analytics precomputation, file cleanup).

Modules under `apps/api/src/modules/<domain>` follow a strict layered architecture (`routes -> controller -> service -> repository -> model`). Cross-module communication is permitted **only** via another module's exported Service interface or via asynchronous Domain/Outbox events. Direct imports of another module's Mongoose models are prohibited.

## Alternatives Considered

1. **Microservices from Day 1:** Rejected. Introduces network serialization overhead, distributed transactions across multiple databases, complex local dev environments, and deployment orchestration overhead (Kubernetes/service mesh) before domain boundaries are even stabilized.
2. **Single-Process Monolith (API + Workers in one Node process):** Rejected. CPU-heavy analytics aggregations or bursty email/file processing inside the API process would compete for the single Node.js event loop and degrade interactive `p95` HTTP latency.

## Consequences

- **Positive:**
  - Single-command local debugging and atomic MongoDB ACID transactions across modules (e.g., Task mutation + Outbox event).
  - Clean separation of interactive traffic (API) vs. background throughput (Worker).
  - Future-proof extraction: if `chat` or `analytics` requires independent scaling or a different language later, its folder already has explicit Service/Event boundaries.
- **Negative / Discipline Required:**
  - Developers must actively enforce module boundaries during code reviews (no cross-module DB joins or model imports) so the monolith does not decay into spaghetti code.
