# Inkwell — Backend

Express API, PostgreSQL schema, and background worker for [Inkwell](../README.md). The backend owns authentication and sessions, stories and feeds, comments, likes, bookmarks, notifications, full-text search, image uploads, discovery feeds, and operational endpoints.

> New here? Start with the root [`README.md`](../README.md) for the product tour and quick start, and [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) for the system design. Decisions are recorded in [`docs/adr/`](../docs/adr/).

## Stack

- **Runtime:** Node.js 22.12+ (Node 22 in Docker/CI), ESM, TypeScript strict mode
- **HTTP:** [Express 5](https://expressjs.com) with `helmet`, `cors`, `cookie-parser`, and `multer`; app factory in `src/app.ts` with dependency-injected routers
- **Data:** PostgreSQL 14+, Prisma ORM + Prisma Migrate (plain SQL migrations in `prisma/migrations/`)
- **Validation:** Zod schemas and DTO types from the shared `@inkwell/common` workspace
- **Auth:** bcrypt password hashes, HS256 JWT via `jsonwebtoken` referencing a server-side `Session` row, `HttpOnly` cookie or bearer token
- **Background jobs:** Postgres-backed queue (`FOR UPDATE SKIP LOCKED`); publish fan-out runs inline, with an optional standalone worker (Docker) or protected cron endpoint (Vercel) for retries/housekeeping
- **Build:** `tsx` in development; `tsup` outputs ESM `dist/index.js`/`dist/worker.js` for servers and CommonJS `dist/vercel/vercel.cjs` for the Vercel function

## Layout

```text
backend/
├── prisma/
│   ├── schema.prisma                  # models, enums, indexes
│   ├── migrations/                    # SQL migrations (init, flagship platform, schema-safe FTS)
│   └── seed.ts                        # re-runnable demo reset (clears app tables, then seeds 5 writers, stories, comments, follows…)
├── src/
│   ├── index.ts                       # standalone HTTP server + graceful shutdown
│   ├── worker.ts                      # optional worker process entrypoint
│   ├── vercel.ts                      # lazy serverless handler entrypoint used by api/index.js
│   ├── app.ts                         # middleware, ops/cron endpoints, routers, error handler
│   ├── config.ts                      # fail-fast environment validation
│   ├── routes/                        # auth, posts, comments, users, tags, search, notifications, uploads, feeds
│   ├── services/                      # post, comment, search, notification, session domain logic
│   ├── middleware/                    # auth (optionalAuth/requireAuth), rateLimit
│   ├── jobs/                          # queue (enqueue/claim/complete/fail), processor, handlers, worker loop
│   └── lib/                           # prisma + tableRef, search, uploads, validation, metrics, logger, serializers, text
├── tests/
│   ├── unit/                          # 72 fast tests (no database)
│   └── integration/                   # 50 tests against the real app + PostgreSQL (api.test.ts, flagship.test.ts)
├── openapi.yaml                       # OpenAPI 3 reference served at /api/openapi.yaml and /api/docs
├── tsup.vercel.config.ts              # CommonJS bundle config for the Vercel function
├── Dockerfile                         # multi-stage image used for both API and worker
├── .env.example                       # documented development configuration
└── .env.test.example                  # integration-test configuration (TEST_DATABASE_URL + JWT_SECRET)
```

## Local development

Run these from the repository root unless noted. The API depends on the built `@inkwell/common` workspace and a generated Prisma client.

```bash
npm install
npm run build -w common
npx prisma generate --schema backend/prisma/schema.prisma

cp backend/.env.example backend/.env              # set DATABASE_URL and a ≥ 32 char JWT_SECRET
npm run db:migrate                                # applies prisma/migrations to the database in DATABASE_URL
npm run db:seed                                   # optional demo content

# From the repo root, run API (8787), worker, and web client (5173) together:
npm run dev
# …or individually from backend/:
npm run dev            # API with watch reload on http://localhost:8787
npm run worker         # background job worker
```

Check it is alive:

- <http://localhost:8787/api/v1/health>
- <http://localhost:8787/health/ready>
- <http://localhost:8787/api/docs> (Scalar API reference)
- <http://localhost:8787/metrics>

## Scripts

| Command (in `backend/`) | What it does |
| --- | --- |
| `npm run dev` | `tsx watch src/index.ts` — API with reload |
| `npm run worker` | `tsx src/worker.ts` — job worker |
| `npm run dev:worker` | Worker with watch reload |
| `npm run build` | `tsup` bundles `src/index.ts` → `dist/index.js`, `src/worker.ts` → `dist/worker.js`, and `src/vercel.ts` → `dist/vercel/vercel.cjs` |
| `npm run build:vercel` | Rebuilds only the CommonJS Vercel bundle |
| `npm start` / `npm run start:worker` | Run bundled API / worker (`node dist/index.js` / `node dist/worker.js`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests (`tests/unit`, excludes integration) |
| `npm run test:e2e` | Integration tests (`tests/integration`, sequential with `--no-file-parallelism`) |
| `npm run db:generate` | `prisma generate` |
| `npm run db:migrate` | `prisma migrate deploy` |
| `npm run db:migrate:dev` | `prisma migrate dev` (for creating new migrations) |
| `npm run db:seed` | `tsx prisma/seed.ts` |
| `npm run db:studio` | Prisma Studio |

The bundle keeps `openapi.yaml` external: `src/app.ts` resolves it from `backend/openapi.yaml` (repository root), `api/openapi.yaml` or `frontend/api/openapi.yaml` (staged Vercel function payload), or `openapi.yaml` next to the working directory. During `npm run build:vercel`, `scripts/prepare-vercel-functions.cjs` stages the self-contained `vercel.cjs`, Prisma schema and query engine(s), and `openapi.yaml` next to both serverless entrypoints (`api/index.js` and `frontend/api/index.js`); each `vercel.json` uses `functions["api/index.js"].includeFiles: "api/**"` to ship those files with the function.

## Configuration

All variables are validated in `src/config.ts`; the process exits with a clear message on unsafe values (for example a short or missing `JWT_SECRET` in production, `SameSite=None` without `Secure`, or bcrypt cost below 12 in production). See [`.env.example`](.env.example) for comments on each value.

| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` enables stricter config validation and `Secure` cookies by default |
| `PORT` | `8787` | HTTP port |
| `DATABASE_URL` | — (required) | PostgreSQL URL; append `?schema=name` to target a non-public schema |
| `JWT_SECRET` | dev-only fallback | ≥ 32 characters; **required in production** |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated credentialed origins |
| `COOKIE_SAMESITE` | `Lax` | `Lax`, `Strict`, or `None` (requires `COOKIE_SECURE=true`) |
| `COOKIE_SECURE` | `true` in production | Set `false` only for plain-HTTP localhost |
| `BCRYPT_ROUNDS` | `12` | 4–15; minimum 12 enforced in production |
| `RATE_LIMIT_ENABLED` | `true` | Per-process in-memory buckets |
| `APP_URL` | `http://localhost:5173` | Web origin used in RSS, sitemap, robots.txt |
| `PUBLIC_API_URL` | `http://localhost:${PORT}` | Public API origin used to build absolute upload URLs (same origin on Vercel) |
| `CRON_SECRET` | unset | Optional shared secret (≥ 16 chars) for `GET /api/cron/jobs`; Vercel Cron sends `Authorization: Bearer <secret>` |
| `WORKER_POLL_MS` | `2000` | Worker idle poll interval (50–60000 ms); the API also reads it to validate config |

Integration tests read `backend/.env.test` (`TEST_DATABASE_URL`, `JWT_SECRET`) — see [`.env.test.example`](.env.test.example). Tests override bcrypt rounds (4), disable rate limits, use a fixture `CRON_SECRET`, and reset the `Upload` table alongside other application tables.

## API overview

Base path `/api/v1`. The full contract with request/response schemas lives in [`openapi.yaml`](openapi.yaml) and is browsable at `/api/docs`.

| Group | Routes |
| --- | --- |
| Auth & sessions | `POST /auth/signup`, `POST /auth/signin`, `POST /auth/signout`, `GET /auth/me`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `POST /auth/sessions/revoke-others`, `POST /auth/change-password` |
| Posts | `GET /posts` (`tab`, `q`, `tag`, `author`, `page`, `limit`), `POST /posts`, `GET /posts/:slug`, `PUT /posts/:slug`, `DELETE /posts/:slug`, `POST /posts/:slug/like`, `POST /posts/:slug/bookmark`, `GET /posts/:slug/comments`, `POST /posts/:slug/comments`, `DELETE /comments/:id` |
| Users | `PATCH /users/me`, `GET /users/me/posts`, `GET /users/me/bookmarks`, `GET /users/me/stats`, `GET /users/:username`, `GET /users/:username/posts`, `POST /users/:username/follow` |
| Tags & search | `GET /tags/trending`, `GET /search?q=&type=&limit=` |
| Notifications | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all` |
| Uploads | `POST /uploads/image` (auth, multipart `file`), `GET /uploads/:filename` |
| Discovery & ops | `GET /feed.xml`, `GET /sitemap.xml`, `GET /robots.txt`, `GET /api/v1/health`, `GET /health/live`, `GET /health/ready`, `GET /metrics`, `GET /api/openapi.yaml`, `GET /api/docs` |

Errors share one envelope: `{ "error": { "code": "…", "message": "…", "details"?: [{ "path": "…", "message": "…" }] } }`.

### Middleware order (`src/app.ts`)

1. `helmet()` security headers (default CSP disabled so the Scalar docs page can load its pinned CDN bundle and inline bootstrap script; global `Cross-Origin-Resource-Policy` disabled so the uploads route sets its own `cross-origin` value)
2. Request id + access log + Prometheus instrumentation (`X-Request-Id`, request counter, latency histogram; route labels come from Express route patterns joined with each router's mount prefix)
3. `cookie-parser` (reads the `inkwell_session` cookie for auth middleware)
4. CORS allow-list with credentials (allowed origins only, `Vary: Origin` added by `cors`)
5. Cache policy (runs after CORS so it owns the final headers: `Vary: Origin, Cookie, Authorization`, public 15 s window for anonymous public reads, `private, no-store` otherwise; `/api/docs` and `/api/openapi.yaml` own their caching)
6. JSON body limit — `express.json({ limit: "1mb" })` on `/api`, skipping `/api/v1/uploads/*` (uploads use `multer` memory storage with a 2 MB file-size limit)
7. Rate limits — broad `/api/v1` bucket plus stricter signup/signin middleware; story writes and uploads add per-route buckets
8. Routers (`create*Router` factories close over `{ prisma, config }`), then a 404 handler and a central error middleware
9. Error mapping — `ApiError` passes through; `ZodError` becomes `422 VALIDATION_ERROR`; Prisma `P2025/P2002/P2003` become `404/409/422`; body-parser `entity.too.large` → `413 PAYLOAD_TOO_LARGE` and `entity.parse.failed` → `400 INVALID_JSON`; multer `LIMIT_FILE_SIZE` → `413 FILE_TOO_LARGE`; unknown errors are logged and returned as `500 INTERNAL_ERROR` (Express 5 forwards rejected async handlers here automatically)

## Database & migrations

Migrations are plain SQL in `prisma/migrations/`:

1. `20261225000000_init` — core publishing schema (users, posts, tags, comments, likes, bookmarks, follows).
2. `20261226000000_flagship_platform` — sessions, notifications, view dedupe, job queue, initial full-text-search functions, triggers, and indexes.
3. `20261226000001_schema_safe_fts` — rewrites the FTS trigger functions to use `TG_TABLE_SCHEMA` so the same migrations work in any schema.
4. `20261226000002_upload_blobs` — `Upload` table storing validated image bytes in Postgres (`bytea`) instead of local disk.

**Schema-safe SQL:** Prisma's `?schema=` only qualifies ORM queries; raw SQL and PL/pgSQL bodies do not inherit it. Application raw SQL must reference tables via `tableRef(prisma, "Model")` from `src/lib/prisma.ts`; trigger functions must build dynamic SQL with `TG_TABLE_SCHEMA`. The integration suite runs in the non-public `inkwell_test` schema specifically to verify this.

Apply a new migration to both development and test schemas:

```powershell
# from backend/, with backend/.env holding the public DATABASE_URL
npm run db:migrate
# then, pointing DATABASE_URL at the &schema=inkwell_test URL from backend/.env.test
$env:DATABASE_URL = "<test-url>"; npx prisma migrate deploy; Remove-Item Env:DATABASE_URL
```

See [`CONTRIBUTING.md`](../CONTRIBUTING.md#database-changes--migrations) for the full migration workflow.

## Background jobs

Publishing a story enqueues `notify-followers` and immediately runs `processJobs` inline (errors are logged and left for retry), so notifications are delivered even without a resident worker. `src/worker.ts` starts the long-running poll loop (`src/jobs/worker.ts`) for Docker/self-host, while Vercel Cron calls `GET /api/cron/jobs` (daily) to enqueue `prune-post-views` and drain pending/retryable jobs. The cron endpoint requires `Authorization: Bearer <CRON_SECRET>` compared in constant time and denies requests when `CRON_SECRET` is unset.

| Kind | Enqueued when | Effect |
| --- | --- | --- |
| `notify-followers` | A story is published (`postService`), then processed inline | Inserts one `NEW_POST` notification per follower with a unique `dedupeKey` (idempotent; skipped if the post was unpublished or deleted before the run) |
| `prune-post-views` | Cron endpoint, worker, or operational/manual enqueue | Deletes `PostView` dedupe rows older than 30 days |

The claim statement uses `FOR UPDATE SKIP LOCKED`, reclaims stale `RUNNING` jobs after 5 minutes, and applies exponential backoff (`min(1000 · 2^attempts, 5 min)`) up to `maxAttempts` (default 5). Jobs are processed at least once; handlers are written to be idempotent. Queue counts surface in `/api/v1/health` and `inkwell_jobs{status}` on `/metrics`.

Details and trade-offs: [ADR 0003](../docs/adr/0003-postgres-job-queue.md).

## Search, sessions, notifications, uploads (the short version)

- **Search:** trigger-maintained weighted `Post.searchVector` (`title` A, `excerpt`/tags/author B, `content` C) with a GIN index; user input is reduced to a prefix `tsquery` by `buildPrefixTsQuery`; `ts_rank` ordering and `ts_headline` snippets with `«…»` markers; `/search` returns posts, people, and tags. Raw SQL lives in `src/lib/search.ts` and `src/services/searchService.ts`. See [ADR 0001](../docs/adr/0001-postgres-full-text-search.md).
- **Sessions:** JWT carries `sub` + `sid`; `middleware/auth.ts` verifies the signature and then requires an active, unrevoked, unexpired `Session` row; `lastSeenAt` is refreshed at most once per minute. See [ADR 0002](../docs/adr/0002-database-backed-sessions.md).
- **Notifications:** all sources go through `createNotification` (`src/services/notificationService.ts`) with unique nullable `dedupeKey`s so retries and toggles never spam users.
- **Uploads:** `multer` parses the multipart `file` field into memory (2 MB limit); `src/lib/uploads.ts` sniffs PNG/JPEG/GIF/WebP magic bytes, ignores client MIME/filename, and stores bytes under UUID filenames in the Postgres `Upload` table; `app.ts` serves them with immutable caching, `nosniff`, and `Cross-Origin-Resource-Policy: cross-origin`. See [ADR 0005](../docs/adr/0005-validated-image-uploads.md).

## Testing

```bash
# from backend/ (or use `npm test` / `npm run test:e2e` from the root)
npm test             # 72 unit tests — no database needed
npm run test:e2e     # 50 integration tests — needs backend/.env.test + migrated inkwell_test schema
```

- **Unit tests** (`tests/unit/`): tsquery building, magic-byte detection, config validation, rate limiter, auth token helpers, metrics rendering, job backoff/claim logic, text utilities (slugs, excerpts, reading time).
- **Integration tests** (`tests/integration/`): boot the real Express app from `createApp` on an ephemeral `127.0.0.1` port and talk to PostgreSQL through Prisma. `helpers.ts` provides `resetDatabase` (truncates all application tables), `request()` (real `fetch` against the ephemeral server), `api()` (JSON wrapper with cookie/bearer helpers), `closeTestServer()`, and `signUp`/`createPostAs` fixtures.
  - `api.test.ts` — 39 tests covering the core product: auth, posts, feeds, comments, likes, bookmarks, follows, profile, tags.
  - `flagship.test.ts` — 11 tests covering sessions/revocation/password change, notifications, search/snippets/rank maintenance, view dedupe + prune job, inline job fan-out/retry/backoff, protected cron endpoint, bookmarks pagination, Postgres uploads, RSS/sitemap/robots, health/metrics/OpenAPI/cache policy.
- Tests run against the schema in `TEST_DATABASE_URL`; **never** point it at data you care about. Files run sequentially because they share and truncate that schema. Each test has a 120 s timeout to accommodate remote (Neon) databases; a local Postgres is dramatically faster.

## Production build & Docker

```bash
# from the repository root
npm run build -w common
npm run build -w backend      # emits dist/index.js, dist/worker.js, dist/vercel/vercel.cjs + sourcemaps

# all-in-one Vercel production build (what root vercel.json runs)
npm run build:vercel

# container image (build context is the repository root)
docker build -f backend/Dockerfile -t inkwell-api .
```

The Dockerfile is a multi-stage `node:22-alpine` build: install workspaces with `npm ci`, build `common`, generate Prisma Client (including the Linux OpenSSL 3 engine), bundle with `tsup`, then copy the tree into a runtime image running as the non-root `node` user under `tini`. The same image runs the API (`node backend/dist/index.js`, the default CMD) and the worker (`node backend/dist/worker.js`). `docker-compose.yml` at the repository root wires the API with a pre-start `prisma migrate deploy`, a worker that waits for the API healthcheck, PostgreSQL 16, and nginx; uploads live in Postgres so there is no uploads volume.

For Vercel, the project serves the Vite build statically and routes `/api/*`, `/uploads/*`, feeds, metrics, and health to `api/index.js` (or `frontend/api/index.js` when the project Root Directory is `frontend/`), which requires the staged `vercel.cjs` next to it. `npm run build:vercel` bundles all JS dependencies (including Express and Prisma Client) into `backend/dist/vercel/vercel.cjs` via `backend/tsup.vercel.config.ts`, then copies it with the generated Prisma schema/engine(s) and `openapi.yaml` into both `api/` and `frontend/api/`, and syncs `frontend/dist` to root `dist` so either Root Directory layout resolves its output. The handler initializes config and Prisma lazily and is reused across warm invocations. `vercel.json` and `frontend/vercel.json` schedule `GET /api/cron/jobs` daily; set `CRON_SECRET` (≥ 16 chars) in the Vercel project environment. Import the production variables from `.env.vercel` generated from root `.env.vercel.example`.

## Further reading

- [Architecture](../docs/ARCHITECTURE.md) — data model, request lifecycle, search, jobs, caching, operations, testing strategy
- [ADR 0001 — Postgres full-text search](../docs/adr/0001-postgres-full-text-search.md)
- [ADR 0002 — Database-backed sessions](../docs/adr/0002-database-backed-sessions.md)
- [ADR 0003 — Postgres job queue](../docs/adr/0003-postgres-job-queue.md)
- [ADR 0004 — Shared Zod contracts](../docs/adr/0004-shared-zod-contracts.md)
- [ADR 0005 — Validated image uploads](../docs/adr/0005-validated-image-uploads.md)
- [OpenAPI reference](openapi.yaml) · [Contributing](../CONTRIBUTING.md) · [Security policy](../SECURITY.md)
