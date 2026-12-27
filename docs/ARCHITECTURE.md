# Inkwell Architecture

This document explains how Inkwell is put together, why the pieces are shaped the way they are, and where the seams are when it needs to grow. For point-in-time decisions see the [ADRs](./adr/).

## Goals

- **A complete writing and reading product**, not a CRUD demo: discovery, reading, writing, engagement, notifications, and account security are all first-class.
- **Operate it like a service**: health probes, metrics, structured logs, migrations, graceful shutdown, CI, container images.
- **Correctness under retries and concurrency**: idempotent notification creation, `SKIP LOCKED` job claiming, session revocation, transactional toggles.
- **One contract across the stack**: request/response shapes are validated by the same Zod schemas that type the client.
- **Low operational surface**: one relational database holds application data, search indexes, sessions, notifications, the job queue, and uploaded image blobs — deployable entirely on Vercel with no separate backend host.

Non-goals for this iteration: horizontal scale beyond a handful of API instances, multi-region writes, rich-text WYSIWYG editing, and a plugin system.

## System overview

```mermaid
flowchart LR
    subgraph Client
        SPA["React SPA"]
    end

    subgraph Vercel["Single Vercel project"]
        EDGE["Static SPA + rewrites<br/>/api · /uploads · feeds"]
        API["Express 5 serverless function<br/>api/index.js → staged vercel.cjs"]
        CRON["Daily Vercel Cron<br/>/api/cron/jobs"]
    end

    subgraph Storage
        PG[("PostgreSQL<br/>tables · FTS · jobs · Upload blobs")]
    end

    SPA --> EDGE --> API
    API --> PG
    CRON -->|Bearer CRON_SECRET| API
```

The production target is a **single Vercel project** rooted at the repository (a project rooted at `frontend/` is also supported through `frontend/vercel.json`):

| Piece | Entry point | Responsibility |
| --- | --- | --- |
| **Static SPA** | `frontend/dist` (synced to root `dist` for root-directory layouts) | Vite build served by Vercel; SPA fallback rewrite to `/index.html` |
| **API function** | `api/index.js` (or `frontend/api/index.js`) → staged `vercel.cjs` | Express 5 app wrapped as one Node serverless function (lazy config/Prisma init, reused across warm invocations) |
| **Cron** | `vercel.json` / `frontend/vercel.json` → `GET /api/cron/jobs` | Daily housekeeping (`prune-post-views`) and retry drain, authenticated with `CRON_SECRET` |

Root `vercel.json` maps `/api/*`, `/uploads/*`, `/feed.xml`, `/sitemap.xml`, `/robots.txt`, `/metrics`, and `/health/*` to the function and everything else to the SPA. The backend is prebundled to a self-contained CommonJS bundle with `tsup` (`backend/tsup.vercel.config.ts`) during `npm run build:vercel` so Vercel only traces plain JS; `scripts/prepare-vercel-functions.cjs` stages the bundle, generated Prisma schema/engine(s), and `openapi.yaml` next to both entrypoints, and `includeFiles: "api/**"` ships them with the function.

The same codebase remains self-hostable with Docker Compose: `backend/src/index.ts` → `dist/index.js` is the standalone Express server, `backend/src/worker.ts` → `dist/worker.js` polls the `Job` table, and the `frontend` image serves the SPA behind nginx with `/api`, `/uploads`, and feeds proxied to the API. Publish fan-out runs inline in both topologies; the standalone worker is optional and handles retries plus housekeeping. Local development (`npm run dev`) runs API port 8787, worker, and Vite dev server 5173 (proxying `/api` and `/uploads`).

## Data model

```mermaid
erDiagram
    User ||--o{ Post : writes
    User ||--o{ Session : owns
    User ||--o{ Notification : receives
    User ||--o{ Follow : "follower/following"
    User ||--o{ Like : gives
    User ||--o{ Bookmark : saves
    User ||--o{ Comment : writes
    Post ||--o{ Comment : has
    Post ||--o{ Like : receives
    Post ||--o{ Bookmark : receives
    Post ||--o{ PostView : "counted views"
    Post }o--o{ Tag : "tagged (_PostToTag)"
    Post ||--o{ Notification : references
    Comment ||--o{ Notification : references
```

| Model | Notes |
| --- | --- |
| `User` | Unique `email` and `username`, bcrypt `passwordHash`, optional `avatarUrl` |
| `Post` | Unique `slug`, Markdown `content`, `published`/`publishedAt`, denormalized `readingTime` and `views`, trigger-maintained `searchVector tsvector` with a GIN index |
| `Tag` / `_PostToTag` | Implicit many-to-many; tag slugs are the canonical key, names preserve display casing |
| `Like` / `Bookmark` | Composite primary keys `(userId, postId)`; toggles run in transactions |
| `Comment` | Self-referencing `parentId` for one-level threaded display; `onDelete: Cascade` from post, `SetNull` behavior handled in service for replies |
| `Follow` | Composite key `(followerId, followingId)` |
| `Session` | `id` (UUID, carried in JWT `sid`), `userId`, `userAgent`, `ip`, `expiresAt`, `lastSeenAt`, `revokedAt` |
| `Notification` | `type` enum (`LIKE`, `COMMENT`, `REPLY`, `FOLLOW`, `NEW_POST`), `recipientId`, `actorId`, optional `postId`/`commentId`, unique nullable `dedupeKey`, `readAt` |
| `PostView` | Dedupe ledger: `(postId, viewerKey, createdAt)`; rows older than 30 days are pruned |
| `Job` | `kind`, JSONB `payload`, `status` enum (`PENDING`, `RUNNING`, `DONE`, `FAILED`), `runAt`, `attempts`, `maxAttempts`, `lastError`, `lockedAt`, `lockedBy`, `completedAt` |
| `Upload` | Validated raster image blob: unique `filename` (UUID + detected extension), `contentType`, `size`, `data bytea`, `createdAt` |

Migrations are plain SQL under `backend/prisma/migrations/`:

1. `20261225000000_init` — core publishing schema.
2. `20261226000000_flagship_platform` — sessions, notifications, view dedupe, job queue, initial FTS functions/triggers and indexes.
3. `20261226000001_schema_safe_fts` — rewrites the FTS trigger functions to use `TG_TABLE_SCHEMA` so the same migrations work in any Postgres schema (e.g., `inkwell_test`).
4. `20261226000002_upload_blobs` — `Upload` table for Postgres-backed image storage (replaces local disk so serverless deployments work).

## API request lifecycle

Middleware order in `backend/src/app.ts`:

1. **Security headers** — `helmet()` (`nosniff`, frame denial, referrer policy, etc.). Its default `Content-Security-Policy` is disabled so the Scalar reference page can load its pinned CDN bundle and inline bootstrap script, and its global `Cross-Origin-Resource-Policy` is disabled so the uploads route can set `cross-origin` without being overwritten.
2. **Request id & instrumentation** — reuses `X-Request-Id` or generates a UUID, echoes it back, and records `inkwell_http_requests_total` plus an `inkwell_http_request_duration_seconds` observation when the response finishes (errors included). Route labels come from Express's matched route pattern joined with the router's mount prefix (e.g. `/api/v1/posts/:slug`); unmatched requests collapse to `unmatched`.
3. **Cookie parsing** — `cookie-parser` populates `req.cookies` so auth middleware can read the `inkwell_session` cookie; bearer tokens are read from the `Authorization` header.
4. **CORS** — credentialed access only for normalized origins in `CORS_ORIGIN`; exposes request id and rate-limit headers. Allowed responses get `Vary: Origin` from `cors`.
5. **Cache policy** — runs after CORS so it owns the final headers. For GET/HEAD `/api/*` responses it sets `Vary: Origin, Cookie, Authorization`, `private, no-store` on private/credentialed responses, and a short shared-cache window (`public, max-age=15, stale-while-revalidate=60`) for anonymous public reads of posts, search, tags, and public profiles. `/api/docs` and `/api/openapi.yaml` are exempt because those routes set their own `public, max-age=300`; every other `/api/*` response defaults to `no-store`.
6. **Body limits** — `express.json({ limit: "1mb" })` is mounted on `/api` and skips `/api/v1/uploads/*`, where `multer` memory storage enforces a `2 MB` file limit (plus its own multipart error mapping).
7. **Rate limits** — broad `/api/v1` limit (300/min) plus stricter buckets for signup (10 / 15 min) and signin (20 / 15 min); story writes (20/min) and uploads (20/min) add per-route buckets. Keys are per client IP; fixed-window buckets; disabled in tests (`RATE_LIMIT_ENABLED=false`).
8. **Route resolution** — `/` metadata, feeds (`/feed.xml`, `/sitemap.xml`, `/robots.txt`), health (`/health/live`, `/health/ready`, `/api/v1/health`), `/metrics`, `/api/openapi.yaml`, `/api/docs`, `/uploads/:filename`, then versioned routers under `/api/v1/*`. Router factories (`createAuthRouter`, `createPostRouter`, …) close over `{ prisma, config }`, so handlers depend on explicit interfaces rather than globals.
9. **404 & error middleware** — unmatched paths return the shared `404 ROUTE_NOT_FOUND` envelope. A four-argument Express error handler converts thrown/rejected errors into `{ error: { code, message, details? } }`: `ApiError` passes through with its status and code; `ZodError` becomes `422 VALIDATION_ERROR` with field paths; Prisma `P2025/P2002/P2003` map to `404/409/422`; body-parser `entity.too.large` → `413 PAYLOAD_TOO_LARGE` and `entity.parse.failed` → `400 INVALID_JSON`; multer `LIMIT_FILE_SIZE` → `413 FILE_TOO_LARGE`; anything unknown becomes a generic `500 INTERNAL_ERROR` and is logged — never returned. Express 5 forwards rejected async handlers to this middleware automatically, so route code can just `throw`.

### Authentication & sessions

- On signup/signin the API creates a `Session` row (`createSessionRow`), signs an HS256 JWT containing `sub` (user id) and `sid` (session id) with a 7-day expiry, and sets it as the `inkwell_session` cookie (`HttpOnly`, `SameSite` and `Secure` from config, `Path=/`, `Max-Age`).
- `optionalAuth` runs on public routers too. It accepts `Authorization: Bearer` first, then the cookie, verifies the JWT, and loads the session row by `sid`. A session is active only if it belongs to the token's user, is not revoked, and has not expired. Successful authentication refreshes `lastSeenAt` at most once per minute, fire-and-forget.
- `requireAuth` rejects anonymous callers and enforces same-origin for cookie-authenticated unsafe methods (browsers send `Origin` on cross-site POST/PUT/PATCH/DELETE; a mismatched origin gets `403`).
- Consequences: `POST /auth/signout` marks the session revoked and clears the cookie; `DELETE /auth/sessions/:id` revokes one owned session (404 for other users' ids); `POST /auth/sessions/revoke-others` keeps the caller's session; `POST /auth/change-password` verifies the current password, updates the bcrypt hash, and revokes every other active session.
- The bearer token is the raw session cookie value, so CLI/API clients work without cookies while still benefiting from server-side revocation.

### Full-text search

- **Index**: `Post.searchVector` is a weighted `tsvector` built with the `english` configuration: title `A`; excerpt, tags, and author name/username `B`; content `C`. A GIN index backs `@@` queries.
- **Maintenance**: `BEFORE INSERT OR UPDATE` trigger on `Post` (guarded by `pg_trigger_depth() = 0` to avoid recursion) computes the vector; triggers on `_PostToTag` and `User` refresh affected posts when tags or author names change.
- **Query building** (`buildPrefixTsQuery`): lowercases, strips diacritics, keeps letters/numbers only, dedupes, caps at 12 tokens, and joins as `token:* & …`. User input can never inject `tsquery` operators; prefix matching gives search-as-you-type behavior (`desig` → `designing`).
- **Ranking**: `ts_rank(searchVector, query, 32)` (normalized by rank / rank+1) with recency tie-breakers. `ts_headline` returns ~30-word snippets with `«`/`»` markers for client-side highlighting.
- **Unified endpoint**: `GET /api/v1/search?q=&type=all|posts|people|tags&limit=` runs posts, people, and tags in parallel, each capped by `limit` (1–20, default 6). People search requires every word to match name or username (case-insensitive); tag search matches slug/name and returns only tags with published stories. Drafts never appear.
- **`q=` list filter**: `GET /api/v1/posts?q=` uses the same ranked search to collect matching ids, then hydrates them through the normal feed serializer with `snippet` attached.

### Schema-safe raw SQL

Prisma's `?schema=` qualifies ORM queries, but it does not change the connection `search_path`, so raw SQL and trigger bodies must qualify identifiers themselves. `backend/src/lib/prisma.ts` remembers the schema parsed from the connection URL per client and exposes `tableRef(prisma, "Post")` → `"schema"."Post"` for `Prisma.sql` fragments. PL/pgSQL triggers build dynamic SQL with `TG_TABLE_SCHEMA` (`%I`). That is why the same migrations and tests work identically in `public` and `inkwell_test`.

## Domain services

- **Posts & feeds** (`postService.ts`): feed tabs are `latest` (publishedAt desc), `trending` (published within the last 7 days ordered by a view/like/recency score), and `following` (authors the viewer follows). Draft creation requires only a title; publishing enforces a minimum title/content length (`STORY_NOT_READY`). Draft reads/updates by non-authors return `404`. Slugs are unique and derive from the title. Reading time and auto-excerpts are computed server-side.
- **Views**: `GET /posts/:slug` counts a view only for published stories and never for the author. Signed-in readers are keyed `user:<id>`; anonymous readers `anon:<sha256(ip|user-agent)[0..32]>`. If a `PostView` exists for `(postId, viewerKey)` within 12 hours, no increment happens; otherwise the view row and `views` increment commit in one transaction. Raw IPs are never stored.
- **Likes & bookmarks**: idempotent toggles inside transactions with composite keys. Likes create `LIKE` notifications with `dedupeKey = like:<postId>:<userId>`, so unlike→relike cycles do not re-notify. Bookmarks are paginated directly over the `Bookmark` table, newest saved first.
- **Comments**: creating a comment on a published story notifies the parent comment's author (`REPLY`) or the story author (`COMMENT`); a reply to a story author who also wrote the parent comment de-duplicates to one alert because the `dedupeKey` is scoped to `(commentId, recipientId)`. Only comment authors or the story author may delete.

## Notifications & background jobs

### Durable queue on Postgres

Publishing a story enqueues a `notify-followers` job in the same request (not in the same transaction — see trade-offs) and then processes the queue inline with a best-effort `processJobs` call, so followers are notified immediately even on serverless Vercel where no resident worker exists. Inline failures are logged and leave the durable job `PENDING` for retry. The standalone worker loop (`startWorker`, Docker/self-host) polls every `WORKER_POLL_MS` (2 s idle, 25 ms while busy); on Vercel, the daily `GET /api/cron/jobs` endpoint (authenticated with `Authorization: Bearer <CRON_SECRET>` using constant-time comparison; denied when `CRON_SECRET` is unset) enqueues `prune-post-views` and drains pending/retryable jobs in batches.

Claiming is a single atomic statement:

```sql
UPDATE "schema"."Job"
SET status = 'RUNNING', "lockedAt" = now(), "lockedBy" = $worker, attempts = attempts + 1, "updatedAt" = now()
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

- `FOR UPDATE SKIP LOCKED` lets multiple workers claim disjoint batches concurrently without blocking each other.
- Jobs stuck in `RUNNING` past `STALE_JOB_MS` (5 min) are assumed orphaned by a crashed worker and reclaimed.
- On success the job becomes `DONE` with `completedAt`. On failure the error is truncated into `lastError`; if attempts remain the job returns to `PENDING` with `runAt = now + min(1000 * 2^attempts, 5 min)`; otherwise `FAILED`.
- Shutdown (`SIGINT`/`SIGTERM`) stops the timer and awaits the in-flight batch before disconnecting Prisma.

### Handlers

| Kind | Behavior | Idempotency |
| --- | --- | --- |
| `notify-followers` | `{ postId, authorId }`. Re-checks that the post still exists, is published, and belongs to the author (so an unpublish before the worker runs cancels the fan-out). Loads followers (excluding the author) and `createMany({ skipDuplicates: true })` one `NEW_POST` notification each. | Unique `dedupeKey = new_post:<postId>:<followerId>`; re-running or retrying inserts nothing new. |
| `prune-post-views` | Deletes `PostView` rows older than 30 days. | Naturally repeatable. |

All notification sources share `createNotification`, which skips self-notifications and uses `ON CONFLICT DO NOTHING` semantics through `createMany({ skipDuplicates: true })` on the unique `dedupeKey`:

| Event | Type | `dedupeKey` |
| --- | --- | --- |
| Like | `LIKE` | `like:<postId>:<actorId>` |
| Top-level comment | `COMMENT` | `comment:<commentId>:<recipientId>` |
| Reply | `REPLY` | `comment:<commentId>:<recipientId>` |
| Follow | `FOLLOW` | `follow:<followerId>:<targetId>` |
| New story fan-out | `NEW_POST` | `new_post:<postId>:<followerId>` |

The delivery guarantee is at-least-once processing with effectively-once effects. The integration suite exercises inline publish fan-out, replay of a completed job, unpublish/queued-announcement no-op behavior, unknown job kinds, backoff eligibility, retry exhaustion, and the protected cron endpoint.

## Uploads

- `POST /api/v1/uploads/image` requires auth, is rate limited, and accepts `multipart/form-data` with a `file` field. `multer` parses the field into memory with a 2 MB `fileSize` limit; exceeding it returns `413 FILE_TOO_LARGE`.
- The handler rejects non-multipart requests, missing/empty files, and files over 2 MB. It ignores the client's filename and `Content-Type`, inspecting magic bytes instead: PNG (`89 50 4E 47 0D 0A 1A 0A`), JPEG (`FF D8 FF`), GIF (`GIF87a`/`GIF89a`), WebP (`RIFF….WEBP`). Anything else — including SVG or HTML disguised as PNG — is `422 UNSUPPORTED_IMAGE`.
- Accepted files are stored in the **`Upload` table** (`filename` unique UUID + detected extension, `contentType`, `size`, `data bytea`). Postgres storage works on serverless/ephemeral filesystems such as Vercel and across multiple replicas with no shared volume. The response contains an absolute URL built from `PUBLIC_API_URL`, the stored filename, detected content type, and byte size.
- `GET /uploads/:filename` validates the filename against `^[0-9a-f-]{36}\.(png|jpg|webp|gif)$` before querying the database (no path traversal is possible), serves the bytes with the detected MIME type, `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`, and `Cross-Origin-Resource-Policy: cross-origin` so images can be embedded from a CDN or separate web origin.
- Cover images and avatars are stored as validated URLs on `Post`/`User`; the shared Zod schema only accepts `http(s)` URLs or empty string.

See [ADR 0005](./adr/0005-validated-image-uploads.md) for storage trade-offs and the path to object storage.

## Discovery surfaces

- `GET /feed.xml` — RSS 2.0 with Atom self-link and Dublin Core creator, latest 20 published posts, XML-escaped, `application/rss+xml; charset=utf-8`.
- `GET /sitemap.xml` — home page, published stories (with `lastmod`), and writer profiles, up to 5,000 of each, `application/xml; charset=utf-8`.
- `GET /robots.txt` — allows crawling, disallows `/api/`, `/settings`, `/write`, `/dashboard`, `/bookmarks`, and points to the sitemap.
- All three use `APP_URL` (so vanity domains work without code changes) and send `Cache-Control: public, max-age=300, stale-while-revalidate=600`.

## Observability

- **Metrics** (`GET /metrics`, Prometheus text 0.0.4): `inkwell_http_requests_total{method,route,status}`, `inkwell_http_request_duration_seconds` histogram with fixed buckets (5 ms … 10 s), `process_uptime_seconds`, `process_resident_memory_bytes`, `nodejs_heap_size_used_bytes`, `nodejs_heap_size_total_bytes`, and `inkwell_jobs{status}` read live from the database. Route labels use Express route patterns joined with their router mount prefix (e.g., `/api/v1/posts/:slug`) rather than raw URLs to keep cardinality bounded; unmatched paths collapse to `unmatched`. `/metrics` itself is excluded from instrumentation.
- **Probes**: `/health/live` (process), `/health/ready` (`SELECT 1`, returns 503 when the database is unreachable), and `/api/v1/health` (version, uptime, database, job counts) — all `no-store`.
- **Logs**: `createJsonLogger` emits one JSON object per line (`level`, `time`, `service`, `msg`, plus fields). API request logs include method, path, status, duration, and request id; tests inject a no-op logger and silence request logs when `NODE_ENV=test`.
- **API docs**: `backend/openapi.yaml` is served at `/api/openapi.yaml` (cached in memory per process, `public, max-age=300`) and rendered by a Scalar reference page at `/api/docs` (pinned CDN version, forced light theme mapped to Inkwell's paper/ink palette, developer tools and the Scalar Agent disabled, `<noscript>` fallback linking to the raw YAML).

## Frontend architecture

- **Routing** (`App.tsx`): public pages (`/`, `/blog/:slug`, `/profile/:username`) and authenticated pages (`/write`, `/write/:slug`, `/dashboard`, `/bookmarks`, `/notifications`, `/settings`) share `AppShell`; `/signin` and `/signup` are guest-only. `ErrorBoundary` wraps the route tree; `RequireAuth`/`GuestOnly` guard routes using the auth context.
- **Server state** is owned by TanStack Query (`lib/queries.ts`): infinite feeds (`useInfiniteQuery` with `keepPreviousData`), detail queries, and mutations that invalidate precise keys (`notifications`, `notificationsUnread`, `me/bookmarks`, `posts`, etc.). A tiny typed `api()` wrapper in `lib/api.ts` sends `credentials: "include"`, normalizes errors into `ApiError` with `code`/`details`, and handles `204` and network failures.
- **Auth context** calls `GET /auth/me` once on boot; 401 means anonymous. After sign-out or revocation, cached queries are cleared.
- **Command palette** (`CommandPalette.tsx`): `⌘K`/`Ctrl+K` opens a focus-trapped dialog combining quick links and a debounced `/search` query. Results are grouped (stories, writers, tags) with `SnippetText` rendering `«…»` highlights safely as React nodes, and arrow/Enter/Esc keyboard support.
- **Notifications**: `NotificationBell` polls the unread count (paused when signed out), shows a preview dropdown of recent items, and links to `/notifications` which has unread filtering, pagination/load-more, and per-item / mark-all-read mutations.
- **Security settings** (`SecuritySettings.tsx`): change-password form with client-side validation mirroring the shared schema; active session list with parsed device labels (`describeUserAgent`), current-session badge, revoke button per session, and "sign out everywhere else".
- **WritePage**: Markdown editor with live preview. Existing stories autosave 1.8 s after the last edit via `PUT /posts/:slug`, serialized so a manual Save awaits any in-flight autosave before writing (no out-of-order overwrite), with an error state and "Autosave paused" indicator. New stories are backed up to `localStorage` (`inkwell:draft:new`) every 700 ms and offer Restore/Discard on return. Cover uploads use the same validated upload endpoint as the API.
- **Accessibility & resilience**: skip link to `#main-content`, semantic landmarks, focus rings, keyboard-operable dialogs, `aria-live` status messages, and an `ErrorBoundary` with reload/recovery actions.
- **Build & tests**: Vite 7 with Tailwind CSS v4 and self-hosted variable fonts (Inter, Newsreader, JetBrains Mono via Fontsource). Vitest + Testing Library + jsdom cover logic, API response parsing, and components (59 tests).

## Configuration & environments

`loadConfig` fails fast on unsafe configuration: short `JWT_SECRET` (and no fallback in production), `SameSite=None` without `Secure`, bcrypt cost below 12 in production, invalid URLs, out-of-range ports/intervals, and a configured `CRON_SECRET` shorter than 16 characters.

- **Local**: `backend/.env` points at a dev database; Vite proxies `/api` and `/uploads` so cookies are same-origin.
- **Tests**: `backend/.env.test` supplies `TEST_DATABASE_URL` (separate schema or branch) and a test `JWT_SECRET`; `testConfig` lowers bcrypt rounds to 4, disables rate limits, sets a fixture `CRON_SECRET`, and truncates `Upload` with the other application tables between tests.
- **Vercel**: root `vercel.json` + `api/index.js` (or `frontend/vercel.json` + `frontend/api/index.js` when the project Root Directory is `frontend/`); environment variables are imported from `.env.vercel` (see `.env.vercel.example`): pooled `DATABASE_URL`, `JWT_SECRET`, `CRON_SECRET`, same-origin `CORS_ORIGIN`/`APP_URL`/`PUBLIC_API_URL`, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=Lax`, and `VITE_API_URL` empty/unset so the SPA calls `/api/v1` on the same origin (the legacy `https://your-api-host.example.com/api/v1` placeholder is treated as unset at runtime).
- **Docker Compose**: production mode inside containers, Postgres 16 with healthchecks, API running migrations on boot, worker sharing the same image, nginx serving the SPA and proxying `/api`, `/uploads`, and feeds. The compose defaults are for local evaluation; real deployments must set `JWT_SECRET`, `APP_URL`, `PUBLIC_API_URL`, `CORS_ORIGIN`, and typically `COOKIE_SECURE=true` + `COOKIE_SAMESITE=None` when web and API are on different sites.
- **CI**: GitHub Actions runs Postgres 16 as a service, applies migrations to `public` and `inkwell_test`, then typechecks, lints, runs unit + integration tests, builds production bundles (including the Vercel CJS bundle), and builds both Docker images.

## Testing strategy

| Layer | Location | What it proves |
| --- | --- | --- |
| Unit (72) | `backend/tests/unit/` | Pure logic: tsquery building, upload sniffing/validation, config guards, rate limiter, auth token helpers, metrics rendering, job backoff, text utilities (slugs, excerpts, reading time) |
| Integration (50) | `backend/tests/integration/` | Real Express app over HTTP (ephemeral local port) + real Postgres through Prisma: `api.test.ts` (core product flows) and `flagship.test.ts` (sessions, password rotation, notifications, search, view dedupe, job queue/cron, bookmarks pagination, uploads, feeds, ops/docs/cache policy) |
| Component/unit (59) | `frontend/src/**/*.test.ts(x)` | Pure helpers, API response parsing, and interactive components with mocked `api`, jsdom, and Testing Library |
| Contract (5) | `common/src/index.test.ts` | Shared Zod schema edge cases |

Integration tests trade speed for fidelity: they boot the Express app on an ephemeral `127.0.0.1` port, send real HTTP requests with `fetch`, hit a real Postgres (Neon in development, ~250 ms/query, hence 120 s test timeouts), truncate application tables between tests, and run sequentially (`--no-file-parallelism`) because all test files share one schema. In CI the database is a local service container, so the same suite runs in seconds.

## Known limits & evolution

- **Job enqueue is not transactional with the write it follows.** `notify-followers` is enqueued immediately after the post transaction commits. If the process crashes in that window, the fan-out is skipped (the story itself is still published). Tightening this to a true transactional outbox means inserting the job inside the same transaction as the post write; the handler is already idempotent and would need no changes.
- **Polling worker**: idle latency is bounded by `WORKER_POLL_MS`. For near-real-time jobs, add `LISTEN/NOTIFY` to wake the worker on enqueue.
- **Single-instance rate limiter**: counters live in process memory; move to Redis when running multiple API replicas.
- **Postgres upload storage**: blobs in `Upload` work everywhere Postgres is reachable (including serverless Vercel) but grow database size/backups and stream through the function without a CDN; S3/R2 with presigned uploads is the natural next step for large media volumes.
- **Serverless job scheduling**: publish notifications run inline and cron provides daily retries/housekeeping; there is no sub-minute background processing on Vercel without a resident worker or external scheduler.
- **Search is lexical**: no typo tolerance or synonyms yet; `pg_trgm` or a dedicated engine handles that when needed.
- **OpenAPI is hand-maintained**: it can drift from Zod schemas; generating it from the shared schemas would remove that risk.
- **Sessions are checked in the database on every authenticated request**: fast locally, but a short-TTL cache (or per-request batching) would reduce database round-trips at scale.
