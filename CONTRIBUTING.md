# Contributing to Inkwell

Thanks for taking the time to improve Inkwell. This guide covers how to get a productive local setup, the conventions the codebase relies on, and what a pull request is expected to include.

By participating you agree to keep discussion respectful and to follow the [security policy](SECURITY.md) for anything vulnerability-related (never open a public issue for a security bug).

## Prerequisites

- **Node.js 22.12+** (CI and Docker use Node 22) and npm 10+ (the repository uses npm workspaces).
- **PostgreSQL 14+** — a local server, a Docker container, or a hosted database such as [Neon](https://neon.tech). Two schemas (or two branches) are recommended: one for development, one for tests.
- **Git**.
- Optional: Docker Desktop / Docker Engine with Compose v2 if you want to exercise the container setup.

## Getting set up

```bash
# 1. Install all workspaces and generate the Prisma client
npm install
npx prisma generate --schema backend/prisma/schema.prisma

# 2. Build the shared contract package (required before typecheck/tests/build)
npm run build -w common

# 3. Configure and migrate the development database
cp backend/.env.example backend/.env          # set DATABASE_URL and JWT_SECRET
npm run db:migrate
npm run db:seed                               # optional demo content

# 4. Configure the integration-test database (separate schema/branch!)
cp backend/.env.test.example backend/.env.test
# Create the schema, then apply migrations to it with DATABASE_URL pointing at &schema=inkwell_test:
#   psql "<your-url>" -c 'CREATE SCHEMA IF NOT EXISTS inkwell_test;'
#   $env:DATABASE_URL = "<your-url>&schema=inkwell_test"; npx prisma migrate deploy; Remove-Item Env:DATABASE_URL
# (PowerShell syntax shown; use your shell's equivalent elsewhere.)

# 5. Run API (8787), worker, and web client (5173) together
npm run dev
```

`npm run setup` runs `npm install`, Prisma client generation, and the `common` build in one step. The Vite dev server proxies `/api` and `/uploads` to `http://localhost:8787`, so cookies stay first-party in development.

Demo accounts after `npm run db:seed`: `maya@inkwell.dev` / `password123` (and `jonas@`, `priya@`, `theo@`, `amara@inkwell.dev`). They are for local demos only.

## Repository map

| Path | What lives there |
| --- | --- |
| `common/` | `@inkwell/common`: Zod input schemas, shared limits, response DTO types |
| `backend/src/routes/` | Express routers (auth, posts, comments, users, tags, search, notifications, uploads, feeds) |
| `backend/src/services/` | Domain logic (post, comment, search, notification, session) |
| `backend/src/jobs/` | Durable job queue: enqueue, claim, processor, handlers, worker loop |
| `backend/src/lib/` | Prisma + schema-safe `tableRef`, search helpers, uploads, metrics, logger, serializers, text utilities |
| `backend/src/app.ts` | App factory: middleware stack, ops endpoints, router mounting, error handler |
| `backend/src/index.ts` / `worker.ts` | Standalone API server and worker entry points (Docker/self-host) |
| `backend/src/vercel.ts` | Lazy serverless handler entry point bundled for Vercel |
| `backend/prisma/` | `schema.prisma`, hand-reviewed SQL migrations, demo seed |
| `backend/tests/unit/` | Fast, database-free unit tests |
| `backend/tests/integration/` | Full-app tests against real PostgreSQL |
| `frontend/src/` | React 19 SPA: pages, components, lib (API client, queries, drafts, snippets, uploads), tests |
| `api/index.js`, `vercel.json` | Single-project Vercel function entrypoint and build/rewrite/cron configuration |
| `docs/` | Architecture document, ADRs, screenshots |
| `.github/workflows/ci.yml` | CI pipeline |

Deeper design material: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/adr/`](docs/adr/).

## Everyday commands

Run from the repository root unless noted.

| Command | Purpose |
| --- | --- |
| `npm run dev` | API + worker + Vite dev server concurrently |
| `npm run worker -w backend` | Worker only |
| `npm run build` | Build `common`, bundle backend (`tsup`, including the Vercel CJS bundle), build frontend (`tsc -b && vite build`) |
| `npm run build:vercel` | Production Vercel build: common, Prisma generate, backend Vercel bundle, frontend build |
| `npm run typecheck` | Strict `tsc --noEmit` across all three workspaces |
| `npm run lint` | ESLint for the frontend workspace |
| `npm test` | Unit + component tests (common, backend, frontend) |
| `npm run test:e2e` | Backend integration suite against real Postgres (sequential) |
| `npm run db:migrate` | Apply pending migrations (`prisma migrate deploy`) |
| `npm run db:seed` | Seed demo writers, stories, comments, follows, notifications data |
| `npm run db:studio` | Prisma Studio |

Workspace-scoped examples: `npm run dev -w backend`, `npm run worker -w backend`, `npm run test -w frontend`, `npm run test:watch -w frontend`, `npx vitest run tests/unit/search.test.ts` (from `backend`), `npx vitest run tests/integration/flagship.test.ts --no-file-parallelism -t "search"` (from `backend`).

## Conventions

### TypeScript & code style

- Strict TypeScript everywhere (`strict`, `noUnusedLocals`, `verbatimModuleSyntax` in the frontend). Avoid `any`; prefer `unknown` plus schema parsing at boundaries.
- ESM throughout (`"type": "module"`). Use `import type` for type-only imports.
- Match the style of the surrounding module: small focused functions, early returns, named exports, explicit return types on exported service functions where they aid readability.
- No default exports in backend code; React components follow the existing file-per-component pattern.
- Keep route handlers thin: validate → call a service → serialize. Domain errors are thrown as `ApiError` with a stable code and status; the central Express error middleware in `backend/src/app.ts` turns them into the standard envelope. Never return ad-hoc error shapes.
- Comments should explain *why* (invariants, trade-offs, non-obvious SQL), not restate the code.

### Shared contracts first

Anything that crosses the API boundary belongs in `common/src/index.ts`:

1. Add or extend the Zod input schema and/or the response DTO interface.
2. Add a `common/src/index.test.ts` case when you add or tighten a schema.
3. Use it in the backend via `parseJson`/`parseQuery`/`parseParam` and type the response with the shared DTO.
4. Consume it in the frontend from `@inkwell/common` (never redeclare shapes or limits locally).

### Database changes & migrations

- Edit `backend/prisma/schema.prisma`, then create a migration. Because development runs on a hosted database, `prisma migrate dev` is not always usable directly; `npx prisma migrate dev --name <name> --create-only` (or a hand-written timestamped folder under `backend/prisma/migrations/`) is fine. **Review the generated SQL before applying it**, and never edit a migration that has already been applied to a shared database — add a new one instead.
- Hand-written SQL is expected for what Prisma Migrate cannot express: GIN indexes, triggers, functions, `CHECK` constraints, partial indexes. Keep it idempotent-friendly and formatted like the existing migrations (`20261226000000_flagship_platform`, `20261226000001_schema_safe_fts`, `20261226000002_upload_blobs`).
- **Schema-safe SQL is mandatory.** Prisma's `?schema=` only qualifies ORM queries; it does not change the connection `search_path`. Therefore:
  - In application raw SQL (`Prisma.sql`), reference tables only through `tableRef(prisma, "ModelName")` from `backend/src/lib/prisma.ts`.
  - Inside PL/pgSQL trigger functions, build dynamic SQL with `TG_TABLE_SCHEMA` and `format('%I.%I', …)` so the same migration works in `public` and `inkwell_test`.
  - Integration tests run in the non-public `inkwell_test` schema precisely to catch any omission.
- Apply new migrations to **both** schemas: `npm run db:migrate` with `backend/.env` (`public`), then with `DATABASE_URL` pointed at `&schema=inkwell_test` (`backend/.env.test`). In PowerShell: `$env:DATABASE_URL = "<test url>"; npx prisma migrate deploy; Remove-Item Env:DATABASE_URL`.
- `prisma/seed.ts` clears the application tables and recreates demo data, so `npm run db:seed` is re-runnable but **destructive** — never point it at a database whose data you care about. Keep changes deterministic and update the script when you add required columns.

### Backend patterns

- **Auth**: public routes use `optionalAuth`; protected routes use `requireAuth`. Read `c.var.user` / `c.var.sessionId` only after the middleware ran. Never trust client-supplied user ids for ownership checks — scope queries by the authenticated user id in SQL (`where: { id, userId }`).
- **Raw SQL**: always parameterize with tagged templates (`Prisma.sql` / `prisma.$queryRaw`), never string concatenation. User input reaching `to_tsquery` must go through `buildPrefixTsQuery`.
- **Notifications** go through `createNotification` so self-notifications are skipped and `dedupeKey` uniqueness is respected.
- **Background work** goes through `enqueueJob` + a handler registered in `backend/src/jobs/handlers.ts`. Handlers must be idempotent (assume at-least-once delivery and replays).
- **Uploads**: never trust client MIME types or filenames; extend `detectImageType`/`IMAGE_CONTENT_TYPES` together if a new format is ever accepted.
- **Caching**: public anonymous GETs on posts/search/tags/profiles get the short public cache policy; anything credentialed or user-specific must remain `private, no-store`. New public GET routes should be added to the cache-policy allow-list deliberately.

### Frontend patterns

- Server state lives in TanStack Query (`frontend/src/lib/queries.ts`); don't mirror server data into `useState`. Invalidate precise keys after mutations.
- All HTTP calls go through the typed `api()` wrapper in `frontend/src/lib/api.ts` (it sends `credentials: "include"` and normalizes errors to `ApiError` with `code`/`details`).
- Use existing primitives (`Button`, `Input`, toast via `sonner`, `SnippetText`, etc.) and match Tailwind design tokens instead of one-off styles.
- New interactive components need accessible names, keyboard operation, and an `aria-live` announcement where state changes matter.
- Tests: Vitest + Testing Library + jsdom. Mock the API module with the pattern in `frontend/src/test/apiMock.ts`, wrap in `QueryClientProvider` (`retry: false`) + `MemoryRouter` + `AuthContext.Provider`, and mock `sonner`. Test behaviour through roles and accessible names, not implementation details.

### Testing expectations

| Change | Expected tests |
| --- | --- |
| Pure helper / schema / validator | Unit test beside it (`backend/tests/unit`, `common/src/index.test.ts`, or `frontend/src/lib/*.test.ts`) |
| New or changed API behaviour | Integration test in `backend/tests/integration/` — both the happy path and the important failure/authorization path |
| New or changed UI behaviour | Component test with Testing Library |
| Bug fix | A regression test that fails before the fix |

Integration tests talk to a real Postgres and **truncate every application table before each test**. They run sequentially (`--no-file-parallelism`) because all files share the `inkwell_test` schema never point `TEST_DATABASE_URL` at a database whose data you care about. Expect a remote database to be slow (the suite allows 120 s per test); a local Postgres runs the whole suite in seconds.

## Adding a feature — checklist

**New endpoint**

1. Shared input schema and response DTO in `common/` (+ tests).
2. Service function in `backend/src/services/` with ownership/visibility rules enforced in the query.
3. Thin route in the relevant `backend/src/routes/` module; mount it if it is a new router.
4. Decide the cache class (public vs. private) and add metrics/logging only if the default instrumentation is insufficient.
5. Integration tests: success, validation failure, unauthenticated, and cross-user authorization.
6. Document the path and schemas in `backend/openapi.yaml`.
7. Frontend hook/mutation + UI + component test if user-facing.

**New job kind**

1. Add a handler in `backend/src/jobs/handlers.ts` (must be idempotent; name it in the handler map).
2. Add unit/integration coverage for success, replay, and failure/backoff where relevant.
3. Mention it in `docs/ARCHITECTURE.md` and the `inkwell_jobs` notes if operational behaviour changes.

**Significant architectural decision**

Write an ADR in `docs/adr/` using the existing format (Status, Date, Context, Decision, Alternatives considered, Consequences, Follow-ups) and link it from `docs/ARCHITECTURE.md` / the README trade-offs table. Update `docs/ARCHITECTURE.md` when the system shape described there changes.

## Pull requests

- Keep PRs focused and reviewable; separate refactors from behaviour changes.
- Suggested commit style: Conventional Commits (`feat(search): …`, `fix(auth): …`, `docs: …`, `test: …`, `chore(ci): …`).
- Before pushing, run what CI runs:

  ```bash
  npm run build -w common
  npm run typecheck
  npm run lint
  npm test
  npm run test:e2e      # needs backend/.env.test and a migrated inkwell_test schema
  npm run build
  ```

- PR description: what changed and why, how it was verified, screenshots/GIFs for UI changes, and any follow-ups or known trade-offs.
- Never commit `.env` files, real credentials, or uploaded media. Local environment files (including `.env.vercel`) are git-ignored; commit only the example templates. Uploaded images are stored in Postgres (`Upload`). CI-only secrets live in the workflow file and are clearly marked as fixtures.
- CI (`.github/workflows/ci.yml`) runs against a Postgres 16 service container: migrations on `public` and `inkwell_test`, typecheck, lint, unit tests, integration tests, production builds, and Docker image builds (Docker job runs after quality passes).

## Questions or ideas

Open a discussion or an issue with context (what you tried, what you expected, versions, and logs with secrets removed). For security reports, follow [`SECURITY.md`](SECURITY.md) instead.
