# ADR 0003 — A durable background job queue on PostgreSQL

- **Status:** Accepted
- **Date:** 2026-12-25
- **Deciders:** Inkwell maintainers
- **Related:** [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md#notifications--background-jobs), `backend/src/jobs/queue.ts`, `backend/src/jobs/processor.ts`, `backend/src/jobs/handlers.ts`, `backend/src/jobs/worker.ts`, `backend/src/worker.ts`

## Context

Two pieces of work should not run on the request path:

- **Follower fan-out.** Publishing a story must create one `NEW_POST` notification per follower. Doing that inline makes publish latency grow with follower count, and a mid-request failure leaves the story published with partially delivered notifications and no retry.
- **Housekeeping.** The view-dedupe ledger (`PostView`) grows without bound; rows older than 30 days need periodic deletion.

Requirements: jobs must survive process restarts, be retried with backoff on transient failures, never be processed twice concurrently by two workers, and tolerate being delivered more than once (at-least-once delivery). The deployment already runs PostgreSQL, and the project values a small operational surface.

## Decision

Build a **minimal, durable job queue on a PostgreSQL table**, with an explicit worker process and idempotent handlers.

### Schema

`Job`: `id`, `kind` (handler key), `payload jsonb`, `status` (`PENDING` | `RUNNING` | `DONE` | `FAILED`), `runAt` (earliest eligible time), `attempts`, `maxAttempts` (default 5), `lastError`, `lockedAt`, `lockedBy`, `createdAt`, `updatedAt`, `completedAt`. Index on `(status, runAt)`.

### Enqueue

`enqueueJob(prisma, kind, payload, { runAt?, maxAttempts? })` inserts a `PENDING` row through Prisma. Publishing a story enqueues `notify-followers` with `{ postId, authorId }` immediately after the post transaction commits.

### Claim

Workers claim a batch with one atomic raw-SQL statement so two workers can never take the same job:

```sql
UPDATE "schema"."Job"
SET status = 'RUNNING', "lockedAt" = now(), "lockedBy" = $worker,
    attempts = attempts + 1, "updatedAt" = now()
WHERE id IN (
  SELECT id FROM "schema"."Job"
  WHERE (status = 'PENDING' AND "runAt" <= now())
     OR (status = 'RUNNING' AND "lockedAt" < $staleBefore)
  ORDER BY "runAt" ASC, "createdAt" ASC
  LIMIT $batchSize
  FOR UPDATE SKIP LOCKED
)
RETURNING id, kind, payload, attempts, "maxAttempts"
```

- `FOR UPDATE SKIP LOCKED` lets any number of workers poll the same table concurrently and step over each other's locked rows instead of blocking.
- A `RUNNING` job untouched for longer than `STALE_JOB_MS` (5 minutes) is assumed orphaned by a crashed worker and becomes claimable again — crash recovery without leases or heartbeats.
- `attempts` increments at claim time, so a crash counts as an attempt and poison jobs eventually stop being retried.
- Table identifiers are schema-qualified through `tableRef(prisma, "Job")` because raw SQL bypasses Prisma's `?schema=`.

### Execute, retry, finish

- `processJobs(prisma, { workerId?, batchSize? })` claims and runs one batch and returns `{ claimed, succeeded, failed }`. Handlers are looked up by `kind`.
- Success → `DONE` with `completedAt`, lock cleared.
- Failure → `lastError` (truncated to 2 000 chars); if attempts remain, back to `PENDING` with `runAt = now + min(1000 · 2^attempts, 300 000) ms`; otherwise `FAILED`.
- `startWorker` (`backend/src/worker.ts` → `dist/worker.js`) is a long-running loop: idle poll every `WORKER_POLL_MS` (default 2 s), 25 ms pauses while batches are full. On `SIGINT`/`SIGTERM` it stops polling and awaits the in-flight batch before disconnecting.

### Handlers are idempotent

| Kind | Behaviour | Why re-delivery is safe |
| --- | --- | --- |
| `notify-followers` | Re-loads the post; if it no longer exists, is unpublished, or belongs to a different author, the job succeeds as a no-op. Otherwise inserts one `NEW_POST` notification per follower with `dedupeKey = new_post:<postId>:<followerId>` via `createMany({ skipDuplicates: true })`. | The unique `dedupeKey` makes a replay (or two racing deliveries after a stale-lock reclaim) insert nothing new. Unpublishing before the worker runs cancels the announcement naturally. |
| `prune-post-views` | `deleteMany` of `PostView` rows with `createdAt` older than 30 days. | Deleting the same rows twice is harmless. |

The guarantee is therefore **at-least-once processing with effectively-once effects**. Every other notification source (likes, comments, follows) shares the same `createNotification` helper and unique `dedupeKey` strategy, so retries, double-submits, and like/unlike/like cycles never create duplicates.

## Alternatives considered

| Option | Why not |
| --- | --- |
| In-process fire-and-forget (`setImmediate`/promise without awaiting) | Lost on restart or deploy; no retries, no visibility, and errors vanish into logs. |
| Redis + BullMQ | Excellent tool, but introduces a second stateful service, another credential, and another failure mode; job data would no longer commit next to relational data. |
| `pg-boss` or similar library | Same SQL pattern, but a dependency with its own schema and upgrade path. Writing the ~150 lines explicitly keeps the claim SQL reviewable and testable in-repo. |
| Cloud queue (SQS, Cloud Tasks) | Vendor lock-in, credentials and emulator friction in local development and CI, and no transactional proximity to Postgres data. |
| Transactional outbox inside the post transaction | The most correct enqueue; deferred here to keep `postService` simple. Because the handler is idempotent, moving `enqueueJob` inside the transaction later requires no handler changes (see Known limits). |

## Consequences

**Positive**

- No new infrastructure: jobs live, commit, and are observed in the same database as the rest of the product; local dev and CI need nothing extra.
- Crash-safe and horizontally scalable consumers via `SKIP LOCKED`; retries, exponential backoff, and poison-job quarantine are built in.
- Idempotent handlers make at-least-once delivery safe and are directly exercised by integration tests (replay, unpublish-before-run, backoff eligibility, retry exhaustion, unknown kinds).
- Queue depth is visible in `/api/v1/health` and `inkwell_jobs{status}` in `/metrics`.

**Negative / trade-offs**

- **Enqueue happens after the post transaction commits.** A crash in that small window skips fan-out while the story stays published. Closing it means inserting the job inside the same Prisma transaction (transactional outbox); the handler already tolerates everything.
- **Polling latency.** New jobs wait up to `WORKER_POLL_MS` (plus batch drain time). `LISTEN/NOTIFY` could wake the worker immediately; polling keeps the design simple and robust.
- **The `Job` table is a hot spot** at very high throughput (index contention, vacuum pressure). The index on `(status, runAt)` and small batches keep it comfortable for this scale; high-volume workloads belong on a dedicated broker.
- `DONE` rows are kept for observability and will need pruning (e.g. a `prune-jobs` handler) in long-running deployments.
- No scheduling UI, priorities, or per-tenant fairness yet.

## Follow-ups

- Add a `prune-jobs` handler that deletes `DONE`/`FAILED` rows older than N days.
- Make story publication + enqueue a single transaction (transactional outbox).
- Optional `pg_notify` on enqueue to cut idle latency.
- Dead-letter inspection endpoint for `FAILED` jobs.
