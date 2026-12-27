<div align="center">

# Inkwell

**An editorial publishing platform for thoughtful writing — built like a production system, not a tutorial.**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[Features](#feature-tour) · [Architecture](#architecture) · [Quick start](#quick-start) · [API](#api-surface) · [Testing](#testing) · [Trade-offs](#engineering-decisions--trade-offs) · [Docs](#documentation)

</div>

![Inkwell home feed](docs/screenshots/home.png)

Inkwell is a full-stack publishing platform where writers draft, publish, and grow an audience, and readers discover stories through feeds, tags, full-text search, bookmarks, and notifications.

It started as a basic CRUD blog. It is now a flagship portfolio project that exercises the parts of full-stack engineering that real products need: **PostgreSQL full-text search with ranked snippets**, **database-backed session management**, **a durable Postgres job queue with idempotent handlers**, **safe image uploads**, **observable HTTP services**, **shared end-to-end type contracts**, and a **tested React client**.

---

## Feature tour

### For readers
- **Editorial home feed** with Latest, Trending, and Following tabs, tag filters, search, and cursor-free pagination.
- **Full-text search everywhere** via `⌘K` / `Ctrl+K` command palette: ranked stories with highlighted `«snippets»`, matching writers, tags, and quick navigation — debounced and keyboard-navigable.
- **Article reading experience** with Markdown + syntax highlighting, cover images, reading time, like and bookmark toggles, and threaded comments with replies.
- **Bookmarks** that remember what you saved, newest-first, with real pagination.
- **Notifications** — in-app bell with unread count, dropdown preview, a dedicated inbox page, per-item and mark-all-read; fan-out runs inline on publish with durable retries.
- **Writer profiles** with follow/unfollow, follower counts, and story lists.

### For writers
- **Distraction-free editor** with Markdown preview, live reading-time estimate, tags, cover image, and publish/draft workflow.
- **Autosave that survives real life**: existing stories autosave after 1.8 s of idle time; brand-new stories are backed up to `localStorage` and can be restored or discarded after a refresh or crash.
- **Cover image and avatar uploads** with client-side hints, server-side magic-byte validation, 2 MB limits, and Postgres-backed storage that works on serverless hosts.
- **Writer dashboard** with drafts, published stories, and aggregate stats.
- **Account security settings**: change password (which signs out every other device), view active sessions with device/OS labels, revoke individual sessions, or sign out everywhere else.

### Platform & operations
- **PostgreSQL FTS** with trigger-maintained weighted `searchVector` (title `A`; tags, author, excerpt `B`; content `C`), GIN index, prefix `tsquery`, and `ts_headline` snippets.
- **Server-side sessions** in Postgres: JWT carries a session id, every authenticated request verifies the row, so sign-out and revocation are immediate.
- **Durable job queue on Postgres** using `FOR UPDATE SKIP LOCKED`, exponential backoff, stale-lock recovery, and idempotent handlers (`notify-followers`, `prune-post-views`). Publish fan-out processes inline, while a standalone worker (self-hosted) or protected cron endpoint (Vercel) handles retries and housekeeping.
- **Notifications with deduplication** via unique `dedupeKey`s — retried jobs, like/unlike/like cycles, and double-submits never spam users.
- **Hardened uploads**: auth required, multipart only, 2 MB limit, client MIME/filename ignored, PNG/JPEG/WebP/GIF signatures verified from magic bytes, stored as `bytea` in Postgres (`Upload` table).
- **Deduplicated view counts** (one counted view per signed-in reader or hashed anonymous fingerprint per 12 hours), pruned by a background job.
- **Observability built in**: structured JSON logs, Prometheus `/metrics` (request counters, latency histograms, process gauges, job counts), `/health/live` and `/health/ready` probes, plus an extended `/api/v1/health`.
- **API as a product**: hand-maintained `openapi.yaml` served at `/api/openapi.yaml` with a Scalar reference UI at `/api/docs`.
- **Discovery surfaces**: RSS `/feed.xml`, `/sitemap.xml`, and `/robots.txt`, generated from the database with XML escaping and cache headers.
- **HTTP hygiene**: security headers, request IDs, CORS allow-list with credentials, rate limits on auth/write/upload surfaces, `Vary` and cache policies per route class, explicit 1 MB JSON / 2 MB image body limits.
- **Shared contracts**: one `@inkwell/common` package of Zod schemas and DTO types consumed by both API and web client.

---

## Screenshots

| Search command palette (`⌘K`) | Notifications inbox |
| --- | --- |
| ![Command palette](docs/screenshots/command-palette.png) | ![Notifications](docs/screenshots/notifications.png) |

| Article page | Settings & security |
| --- | --- |
| ![Article page](docs/screenshots/article.png) | ![Settings](docs/screenshots/settings-security.png) |

| Writer editor with autosave | API reference |
| --- | --- |
| ![Write page](docs/screenshots/write.png) | ![API docs](docs/screenshots/api-docs.png) |

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        SPA["React 19 SPA<br/>TanStack Query · Tailwind v4 · React Router"]
    end

    subgraph Vercel["Vercel project (single deployment)"]
        EDGE["Static SPA + rewrites<br/>/api · /uploads · feeds"]
        API["Express 5 serverless function<br/>api/index.js → prebuilt CJS bundle"]
        CRON["Vercel Cron (daily)<br/>GET /api/cron/jobs"]
    end

    subgraph Data
        PG[("PostgreSQL 16 / Neon<br/>relational data · full-text search<br/>sessions · notifications · job queue<br/>uploaded images (bytea)")]
    end

    SPA -->|fetch, HttpOnly cookie| EDGE
    EDGE --> API
    API -->|Prisma + schema-safe raw SQL| PG
    CRON -->|"Authorization: Bearer CRON_SECRET"| API
```

The repository deploys as **one Vercel project**: the Vite SPA is served statically, `/api/*`, `/uploads/*`, feeds, health, and metrics rewrite to the Express function, and a daily Vercel Cron calls the protected job endpoint. Publishing processes follower notifications inline; the cron run drains retries and schedules `prune-post-views`. The same code also runs self-hosted with Docker Compose (nginx + API + optional worker), with no code changes.

**Request lifecycle (API):** security headers (`helmet`) → request id + Prometheus instrumentation → cookie parsing → credentialed CORS → cache-policy headers → scoped JSON body limit → rate limit → per-router auth middleware (cookie or bearer → verify JWT → load active session) → Zod-validated input → service layer → serializers → consistent error envelope. CORS runs before the cache-policy middleware, which owns the final `Vary`/`Cache-Control` headers. Express 5 forwards rejected async handlers to a central error middleware that maps domain, Zod, Prisma, body-parser, and upload errors; failures never leak stack traces or secrets.

Deeper dives live in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and the decision records in [`docs/adr/`](docs/adr/).

### Tech stack

| Layer | Choices |
| --- | --- |
| **API** | Express 5, helmet, cors, cookie-parser, multer, jsonwebtoken (HS256 JWT), Zod, Prisma, bcryptjs |
| **Database** | PostgreSQL (Neon in development; any Postgres 14+ works), Prisma Migrate |
| **Worker** | Standalone Node process (`backend/src/worker.ts`), same Postgres database |
| **Web** | React 19, TypeScript, Vite 7, React Router 7, TanStack Query 5, Tailwind CSS v4, react-markdown + highlight.js, sonner |
| **Shared** | `@inkwell/common` — Zod schemas + TypeScript DTOs for both sides |
| **Testing** | Vitest everywhere; real HTTP requests against the Express app on an ephemeral port for integration tests; Testing Library + jsdom for components |
| **Delivery** | Single-project Vercel deployment (static SPA + Express function + Cron), Docker multi-stage builds, Docker Compose, nginx, GitHub Actions CI |
| **Observability** | Prometheus text metrics, JSON-line logs, liveness/readiness probes |

### Repository layout

```text
.
├── common/                  # @inkwell/common — shared Zod schemas and DTO types
├── backend/
│   ├── prisma/              # schema.prisma, SQL migrations, demo seed
│   ├── src/
│   │   ├── app.ts           # Express app factory (dependency-injected, testable)
│   │   ├── index.ts         # HTTP server entrypoint + graceful shutdown
│   │   ├── worker.ts        # Optional standalone worker entrypoint (Docker/self-host)
│   │   ├── vercel.ts        # Lazy serverless handler entrypoint
│   │   ├── config.ts        # Fail-fast env configuration
│   │   ├── routes/          # auth, posts, comments, users, tags, search, notifications, uploads, feeds
│   │   ├── services/        # Post, comment, search, notification, session logic
│   │   ├── middleware/      # auth, rate limiting
│   │   ├── jobs/            # queue, processor, handlers, poll loop
│   │   └── lib/             # prisma + schema-safe table refs, search, uploads, metrics, logger, serializers
│   ├── tests/unit/          # 72 fast unit tests
│   ├── tests/integration/   # 50 end-to-end API tests over the real app + Postgres
│   ├── openapi.yaml         # OpenAPI 3 spec served by the API
│   ├── tsup.vercel.config.ts # CommonJS serverless bundle config
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── pages/           # Home, Article, Write, Dashboard, Bookmarks, Profile, Settings, Notifications, Auth
│   │   ├── components/      # CommandPalette, NotificationBell, SecuritySettings, ErrorBoundary, etc.
│   │   ├── lib/             # typed API client, TanStack Query hooks, drafts, snippets, uploads, sessions
│   │   └── test/            # shared test setup, fixtures, API mock
│   ├── api/index.js         # Vercel function entrypoint when Root Directory is frontend/
│   ├── vercel.json          # Matching frontend-rooted Vercel config
│   ├── nginx.conf           # SPA + reverse proxy for the Docker image
│   └── Dockerfile
├── api/index.js             # Vercel function entrypoint (requires the staged backend bundle)
├── scripts/prepare-vercel-functions.cjs # Stages bundle + Prisma + OpenAPI for both entrypoints
├── vercel.json              # Root Vercel config: build, rewrites, function includes, cron
├── .env.vercel.example      # Vercel production environment template (copy to .env.vercel)
├── docs/                    # architecture, ADRs, screenshots
├── docker-compose.yml       # db + api + worker + web (self-hosted option)
└── .github/workflows/ci.yml # Postgres service, migrations, typecheck, lint, tests, builds, Docker
```

---

## Quick start

### Option A — Docker Compose (one command)

Requires Docker Desktop / Docker Engine with Compose v2.

```bash
docker compose up --build
docker compose exec api npm run db:seed -w backend   # optional: demo writers, stories, comments
```

- Web app: <http://localhost:8080>
- API + Scalar docs: <http://localhost:8787/api/docs>
- Health: <http://localhost:8787/health/ready> · Metrics: <http://localhost:8787/metrics>

The API container applies Prisma migrations on boot before starting. Override `JWT_SECRET`, `APP_URL`, `PUBLIC_API_URL`, `CORS_ORIGIN`, or `COOKIE_SECURE` through environment variables or a root `.env` file for non-local deployments.

### Option B — Local development

Requires **Node.js 22.12+** (CI and Docker use Node 22) and **PostgreSQL 14+** — a local server or a free [Neon](https://neon.tech) database.

```bash
# 1. Install workspaces and build the shared package
npm install
npm run build -w common
npx prisma generate --schema backend/prisma/schema.prisma

# 2. Configure the API
cp backend/.env.example backend/.env          # then set DATABASE_URL and JWT_SECRET
npm run db:migrate

# 3. Optional: demo data and integration-test database
npm run db:seed
cp backend/.env.test.example backend/.env.test  # TEST_DATABASE_URL + JWT_SECRET (see comment inside)
# apply migrations to the test schema too: npx prisma migrate deploy --schema backend/prisma/schema.prisma
#   with DATABASE_URL pointing at &schema=inkwell_test

# 4. Run API (8787), worker, and web client (5173) together
npm run dev
```

The Vite dev server proxies `/api` and `/uploads` to `http://localhost:8787`, so cookies stay same-origin in development. `npm run dev` uses `concurrently` to boot the API, the background worker, and the frontend.

### Demo accounts

After `npm run db:seed`, sign in at `/signin` with:

| Email | Password | Role |
| --- | --- | --- |
| `maya@inkwell.dev` | `password123` | Staff engineer — most stories, follows, bookmarks |
| `jonas@inkwell.dev`, `priya@inkwell.dev`, `theo@inkwell.dev`, `amara@inkwell.dev` | `password123` | Fellow demo writers |

The seed creates 5 writers, published stories with tags, a draft, comments and replies, follows, likes, and bookmarks. (Never reuse these credentials outside local demos.)

### Environment variables

| Variable | Scope | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | API + worker | — (required) | Postgres connection string; add `?schema=name` for non-public schemas |
| `JWT_SECRET` | API | dev-only fallback | Session JWT signing secret, **≥ 32 chars**; required in production |
| `PORT` | API | `8787` | HTTP port |
| `CORS_ORIGIN` | API | `http://localhost:5173` | Comma-separated credentialed origins |
| `COOKIE_SAMESITE` / `COOKIE_SECURE` | API | `Lax` / `true` in prod | Session cookie attributes |
| `BCRYPT_ROUNDS` | API | `12` (min 12 in prod) | Password hashing cost |
| `RATE_LIMIT_ENABLED` | API | `true` | Toggle in-memory rate limiting |
| `APP_URL` | API | `http://localhost:5173` | Public web origin used in RSS, sitemap, robots.txt |
| `PUBLIC_API_URL` | API | `http://localhost:${PORT}` | Public origin used to build absolute upload URLs (same Vercel origin) |
| `CRON_SECRET` | API | unset | Optional ≥ 16 char shared secret for `GET /api/cron/jobs`; set on Vercel so Cron authenticates |
| `WORKER_POLL_MS` | Worker | `2000` | Idle poll interval (50–60000 ms) |
| `VITE_API_URL` | Web | empty | API base URL; empty = same-origin `/api/v1` (dev proxy / nginx / Vercel) |
| `TEST_DATABASE_URL` | Integration tests | — | Separate schema/branch; every test truncates all tables |
| `JWT_SECRET` (backend/.env.test) | Integration tests | — | ≥ 32 chars for test session tokens |

Copy `backend/.env.example` → `backend/.env`, `backend/.env.test.example` → `backend/.env.test`, and `frontend/.env.example` → `frontend/.env` if you need to override the client base URL. Uploads are stored in Postgres (`Upload` table), so there is no upload directory variable.

### Deploying everything on Vercel (single project)

The repository root is the Vercel project. Root [`vercel.json`](vercel.json) runs `npm run build:vercel`, which builds the shared package, Prisma client, backend bundles (including the self-contained CommonJS serverless bundle), and Vite SPA, then stages the function payloads and static output. It maps `/api/*`, `/uploads/*`, `/feed.xml`, `/sitemap.xml`, `/robots.txt`, `/metrics`, and `/health/*` to the single Express function [`api/index.js`](api/index.js); rewrites other routes to the SPA; and schedules a daily cron for `/api/cron/jobs`.

1. **Vercel project settings** — set **Root Directory** to the repository root (recommended). The framework preset is Vite; root `vercel.json` supplies the install/build commands, output directory, rewrites, and function `includeFiles` (`api/**`: self-contained Express bundle, OpenAPI spec, Prisma schema and Linux engine). A project still rooted at `frontend/` also works: [`frontend/vercel.json`](frontend/vercel.json) and the `build:vercel` script in `frontend/package.json` delegate to the repository root, and `npm run build:vercel` stages the same artifacts under `frontend/api/` + `frontend/dist/` as well as `api/` + `dist/`.
2. **Database** — create a Neon/Postgres database and run migrations:

   ```bash
   # Use the direct (non-pooled) Neon URL for migrations if the pooled URL cannot acquire Prisma's advisory lock
   DATABASE_URL="postgresql://…" npm run db:migrate
   ```

3. **Environment variables** — copy [`.env.vercel.example`](.env.vercel.example) to `.env.vercel` (git-ignored), fill in the real values, and import that file in **Vercel → Project → Settings → Environment Variables** for **Production** (see the table above). Required production values: `DATABASE_URL` (pooled Neon URL), `JWT_SECRET` (≥ 32 chars), `CRON_SECRET` (≥ 16 chars), `CORS_ORIGIN`, `APP_URL`, `PUBLIC_API_URL` (all the same `https://<project>.vercel.app` origin), `COOKIE_SECURE=true`, `COOKIE_SAMESITE=Lax`, and `VITE_API_URL` empty/unset. Remove any old placeholder `VITE_API_URL` value.
4. **Deploy** — push to `main` or run `vercel --prod`. `POST /api/v1/uploads/image` stores image bytes in Postgres, publish fan-out runs inline, and Vercel Cron sends `Authorization: Bearer $CRON_SECRET` to drain retries and prune stale view rows.

### Alternative self-hosted deployment

- **API + worker** — `backend/Dockerfile` builds one image that runs either process: the default command (`node backend/dist/index.js`) serves the API and the worker command (`node backend/dist/worker.js`) drains the job queue. Run `npx prisma migrate deploy --schema backend/prisma/schema.prisma` as a release step (the Compose `api` service does this on boot), and set real values for `DATABASE_URL` and `JWT_SECRET`. Uploaded images live in the database, so no uploads volume is needed.
- **Web** — `frontend/Dockerfile` serves the Vite build through nginx and proxies `/api/`, `/uploads/`, `/feed.xml`, `/sitemap.xml`, and `/robots.txt` to the API, so the browser stays same-origin.
- For a separate web/API origin, set `CORS_ORIGIN`, `APP_URL`, and `PUBLIC_API_URL` to the public HTTPS origins and use `COOKIE_SAMESITE=None` + `COOKIE_SECURE=true`; terminate TLS at the platform or reverse proxy. The worker is safe to scale horizontally because jobs are claimed with `FOR UPDATE SKIP LOCKED`.

---

## API surface

Base URL: `/api/v1`. Full request/response schemas live in [`backend/openapi.yaml`](backend/openapi.yaml) and the interactive reference at **`/api/docs`**.

| Area | Endpoints |
| --- | --- |
| **Auth & sessions** | `POST /auth/signup` · `POST /auth/signin` · `POST /auth/signout` · `GET /auth/me` · `GET /auth/sessions` · `DELETE /auth/sessions/:id` · `POST /auth/sessions/revoke-others` · `POST /auth/change-password` |
| **Stories** | `GET /posts` (`tab`, `q`, `tag`, `author`, `page`, `limit`) · `POST /posts` · `GET /posts/:slug` · `PUT /posts/:slug` · `DELETE /posts/:slug` · `POST /posts/:slug/like` · `POST /posts/:slug/bookmark` · `GET/POST /posts/:slug/comments` · `DELETE /comments/:id` |
| **Writers** | `PATCH /users/me` · `GET /users/me/posts` · `GET /users/me/bookmarks` (paginated) · `GET /users/me/stats` · `GET /users/:username` · `GET /users/:username/posts` · `POST /users/:username/follow` |
| **Discovery** | `GET /tags/trending` · `GET /search?q=&type=all\|posts\|people\|tags&limit=` |
| **Notifications** | `GET /notifications` (`page`, `limit`, `unread=true`) · `GET /notifications/unread-count` · `POST /notifications/:id/read` · `POST /notifications/read-all` |
| **Uploads** | `POST /uploads/image` (multipart `file`, auth required) · `GET /uploads/:filename` |
| **Feeds & ops** | `GET /feed.xml` · `GET /sitemap.xml` · `GET /robots.txt` · `GET /api/v1/health` · `GET /health/live` · `GET /health/ready` · `GET /metrics` · `GET /api/openapi.yaml` · `GET /api/docs` |

Session auth uses an `HttpOnly` cookie (`inkwell_session`) or `Authorization: Bearer <token>` for API clients. Mutations authenticated by cookie enforce an allowed `Origin`; all errors share one envelope:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Enter something to search for.", "details": [{ "path": "q", "message": "…" }] } }
```

Try it with `curl` (against the seeded local API):

```bash
# Sign in and keep the session cookie
curl -s -c jar.txt -H 'Content-Type: application/json' \
  -d '{"email":"maya@inkwell.dev","password":"password123"}' \
  http://localhost:8787/api/v1/auth/signin

# Ranked full-text search with «highlighted» snippets
curl -s 'http://localhost:8787/api/v1/search?q=architecture&limit=3'

# Inspect and revoke other sessions
curl -s -b jar.txt http://localhost:8787/api/v1/auth/sessions
curl -s -b jar.txt -X POST http://localhost:8787/api/v1/auth/sessions/revoke-others

# Upload an image (validated by magic bytes, max 2 MB)
curl -s -b jar.txt -F 'file=@cover.png' http://localhost:8787/api/v1/uploads/image
```

---

## Testing

```bash
npm test            # 136 unit + component tests (common 5, backend 72, frontend 59)
npm run test:e2e    # 50 integration tests against the real Express app + Postgres (inkwell_test schema)
npm run typecheck   # strict TypeScript across all three workspaces
npm run lint        # ESLint (frontend)
```

- **Integration tests** boot the real Express app on an ephemeral local port, send real HTTP requests, and talk to PostgreSQL over Prisma, covering every route group: auth and cookies, session management, password rotation, feeds/filters, comments moderation, likes, bookmarks, notifications, search ranking and snippets, full-text trigger maintenance, view dedupe, uploads (magic bytes, size limits, Postgres storage, serving), inline publish fan-out, job queue draining/retries/backoff, the protected cron endpoint, RSS/sitemap/robots, health, metrics, OpenAPI, and cache headers. They run sequentially (`--no-file-parallelism`) because they intentionally truncate the shared `inkwell_test` schema between tests.
- **Schema isolation**: tests run against a dedicated Postgres schema (`?schema=inkwell_test`), and migration + raw SQL helpers schema-qualify table names so development data is never touched.
- **Component tests** (Vitest + Testing Library + jsdom) cover the command palette, notification bell, security settings, error boundary, snippet highlighting, autosave/local drafts, uploads client, and WritePage autosave flows.
- **CI** runs everything against a throwaway Postgres 16 service container, then builds both Docker images.

---

## Engineering decisions & trade-offs

| Decision | Why | Trade-off | Evolution path |
| --- | --- | --- | --- |
| **Postgres full-text search** over a search cluster | Transactional consistency, weighted ranking, prefix queries and snippets with zero extra infrastructure | No typo tolerance or faceted search; ranking is lexical | `pg_trgm` fuzzy matching, or move to OpenSearch/Meilisearch past ~10⁶ posts ([ADR 0001](docs/adr/0001-postgres-full-text-search.md)) |
| **Database-backed sessions** (JWT carries `sid`) | Instant sign-out and revocation, active-device list, password change invalidates other devices | One primary-key lookup per authenticated request | Cache sessions briefly in Redis when vertically scaling ([ADR 0002](docs/adr/0002-database-backed-sessions.md)) |
| **Postgres job queue** (`FOR UPDATE SKIP LOCKED`) | Jobs commit atomically with app data, retries/backoff built in, no Redis/Broker to operate | Polling adds up to `WORKER_POLL_MS` latency; not a workflow engine | `LISTEN/NOTIFY` wakeups or BullMQ/SQS at high volume ([ADR 0003](docs/adr/0003-postgres-job-queue.md)) |
| **Shared Zod package** (`@inkwell/common`) | One source of truth for validation, request payloads, and DTOs across API and UI | Extra workspace to build in CI/Docker | Generate `openapi.yaml` from the Zod schemas ([ADR 0004](docs/adr/0004-shared-zod-contracts.md)) |
| **Postgres-stored uploads with magic-byte sniffing** | Safe-by-default, works on ephemeral/serverless filesystems (Vercel) and multiple replicas with no extra storage service | Image bytes live in Postgres (backups/size/egress); 2 MB cap per image | S3/R2 presigned uploads + CDN ([ADR 0005](docs/adr/0005-validated-image-uploads.md)) |
| **Idempotent notifications** with unique `dedupeKey` | At-least-once job delivery, like toggles, and double-submits cannot spam inboxes | Rows retain a dedupe key forever | Periodic archival of old notifications |
| **In-memory rate limiting** | Zero dependencies, predictable for a single instance | Buckets are per-process | Redis token bucket behind the same middleware signature |
| **Anonymous view fingerprinting** (salted-less SHA-256 of IP + UA) | Honest counts without storing raw IPs or requiring login | Shared NATs count once per UA | Privacy-preserving daily rotating salt |

More detail on each decision, alternatives, and failure modes lives in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Security

- Passwords hashed with bcrypt (cost 12 in production, enforced by config validation).
- Session tokens are `HttpOnly`, `SameSite=Lax` (configurable), `Secure` in production, and revocable server-side.
- Cookie-authenticated mutations require an allow-listed `Origin`; credentialed CORS is restricted to configured origins.
- Every request body is validated with Zod; unknown fields are stripped; errors never expose internals.
- Uploads ignore client filename/MIME, verify PNG/JPEG/WebP/GIF magic bytes, cap at 2 MB, store bytes in Postgres under random UUID names, and are served with `nosniff` and immutable caching.
- `GET /api/cron/jobs` requires `Authorization: Bearer <CRON_SECRET>` (constant-time comparison) and denies all requests when `CRON_SECRET` is unset; Vercel Cron sends the header automatically.
- Drafts return `404` (not `403`) to non-authors so their existence isn't disclosed; non-owners cannot revoke sessions or mark notifications read.
- Search input is tokenized to letters/numbers before becoming a prefix `tsquery`, eliminating operator injection; raw SQL is parameterized and schema-qualified.
- Security headers via `helmet` (CSP disabled for the Scalar docs page; `Cross-Origin-Resource-Policy` left to the uploads route), JSON (1 MB via `express.json`) and upload (2 MB via `multer` memory storage) limits, request IDs, and scoped rate limits on auth, writes, and uploads.
- See [`SECURITY.md`](SECURITY.md) for reporting and the full control matrix.

---

## Observability & operations

- `GET /metrics` — Prometheus text format: `inkwell_http_requests_total{method,route,status}`, `inkwell_http_request_duration_seconds` histogram, process uptime/memory/heap gauges, `inkwell_jobs{status}` from the database.
- `GET /health/live` (process up) and `GET /health/ready` (database reachable, `503` otherwise) for orchestrator probes.
- `GET /api/v1/health` — version, uptime, database status, job counts.
- JSON-line structured logs including request ids (`X-Request-Id` honored from callers and always echoed).
- Graceful shutdown on `SIGINT`/`SIGTERM` for both API and worker; worker finishes the in-flight batch before exiting.
- On Vercel, publish fan-out runs inline and the daily cron drains pending retries plus `prune-post-views`; health, metrics, docs, feeds, uploads, and SPA routes share one origin.
- Docker Compose wires healthchecks for Postgres, API, and nginx; the worker starts only after the API (and therefore migrations) is healthy.

---

## Roadmap

- [ ] Move uploads to S3/R2 presigned URLs with CDN delivery.
- [ ] Redis-backed rate limiter and short-TTL session cache for multi-instance deployments.
- [ ] Email digests and mention notifications through the worker + a transactional email provider.
- [ ] Real-time notification delivery over SSE (reusing the existing event fan-out).
- [ ] Saved searches, typo-tolerant search (`pg_trgm`), and search analytics.
- [ ] Playwright end-to-end suite on top of the API integration suite.
- [ ] OAuth (GitHub/Google) sign-in alongside password auth.

---

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — system design, data model, request lifecycle, search, jobs, caching, operations.
- [`docs/adr/`](docs/adr/) — Architecture Decision Records:
  - [0001 — Postgres full-text search](docs/adr/0001-postgres-full-text-search.md)
  - [0002 — Database-backed sessions](docs/adr/0002-database-backed-sessions.md)
  - [0003 — Postgres job queue](docs/adr/0003-postgres-job-queue.md)
  - [0004 — Shared Zod contracts](docs/adr/0004-shared-zod-contracts.md)
  - [0005 — Validated image uploads](docs/adr/0005-validated-image-uploads.md)
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — local setup, conventions, migrations, PR checklist.
- [`SECURITY.md`](SECURITY.md) — security model and vulnerability reporting.
- [`backend/README.md`](backend/README.md) and [`frontend/README.md`](frontend/README.md) — workspace-specific notes.

## License

[MIT](./LICENSE) © Inkwell contributors
