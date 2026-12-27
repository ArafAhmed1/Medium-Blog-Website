# Security Policy

## Supported versions

Inkwell is a single-track project (`main`). Security fixes land on `main`; there are no maintained backport branches.

| Version | Supported |
| --- | --- |
| `main` (1.x) | ✅ |
| Older commits / forks | ❌ |

## Reporting a vulnerability

**Please do not open a public issue, discussion, or pull request for a security vulnerability.**

Report it privately through GitHub's **Report a vulnerability** flow under the repository's **Security** tab (private vulnerability reporting / Security Advisories). If that is unavailable in your environment, contact the maintainers directly through the email listed on their GitHub profile rather than filing a public issue.

Helpful reports include:

- A description of the issue and the affected component (endpoint, middleware, upload pipeline, frontend page, CI/Docker configuration).
- Reproduction steps or a proof-of-concept — ideally against a local instance you control.
- Impact: what an attacker gains and what preconditions are required.
- Any suggested remediation.

Please give the maintainers a reasonable window to investigate and release a fix before public disclosure. This is a volunteer-maintained portfolio project, so responses are best-effort; you will receive an acknowledgement as soon as possible and credit in the advisory if you wish.

### Out of scope / expected behaviour

- Findings that require a compromised browser, a malicious extension, physical access, or valid demo credentials on a deployment that never changed the seeded passwords (`password123`) — never deploy demo data to production.
- Missing hardening headers that are listed under “Known limitations” below, unless you can demonstrate concrete impact.
- Volumetric denial-of-service or spam without a specific logic bypass.
- Automated scanner output without a reproducible issue.

## Security model & implemented controls

### Authentication and sessions

- Passwords are hashed with **bcrypt** (cost 12 by default; config validation refuses costs below 12 when `NODE_ENV=production`). Password minimum length and strength rules are shared between client and server via `@inkwell/common`; bcrypt's 72-byte input limit is enforced by schema.
- Login/signup create a server-side `Session` row and sign an HS256 JWT (`sub`, `sid`, 7-day expiry) with `JWT_SECRET`. `JWT_SECRET` must be at least 32 characters; **there is no fallback in production** and the API fails fast on start-up if it is missing.
- The token is delivered as the `inkwell_session` cookie with `HttpOnly`, `Path=/`, `SameSite` from config (default `Lax`), and `Secure` (default `true` in production). API clients may send it as `Authorization: Bearer <token>`.
- Every authenticated request verifies the JWT and then loads the session row, requiring ownership, `revokedAt = null`, and a future `expiresAt`. Sign-out, per-session revocation, “sign out everywhere else”, and password change revoke sessions server-side **immediately**.
- Changing the password verifies the current password and revokes every other active session; reusing the current password is rejected.
- Session revocation is scoped by `userId` in SQL: attempting to revoke another user's session returns `404`.
- Sign-up checks email and username uniqueness case-insensitively at the database level.

### CSRF, CORS, and browser boundaries

- Credentialed CORS is restricted to the comma-separated `CORS_ORIGIN` allow-list.
- Cookie-authenticated unsafe methods (`POST`, `PUT`, `PATCH`, `DELETE`) are rejected with `403` when an `Origin` header is present and not in the allow-list. Combined with `SameSite` cookies, this blocks cross-site request forgery; bearer-token requests (no ambient browser credentials) are exempt from the Origin check.
- Cookies are `HttpOnly`, so XSS cannot read the session token directly.

### Authorization and data exposure

- Every ownership rule is enforced in the query or update statement (`where: { id, userId }`, `updateMany` scoped by `userId`), not in a separate check-then-act step.
- Drafts return `404` to non-authors rather than `403`, so their existence is not disclosed.
- Notifications can only be marked read or listed by their recipient; private data (email, session IP/user agents) is never returned in public profiles.
- Search results, feeds, RSS, sitemap, and tag counts only include published stories. Drafts never enter the search index results or feeds.
- Validation errors never echo secrets; unexpected errors become a generic `500 INTERNAL_ERROR` and are logged server-side without stack traces or connection strings.

### Input validation and injection

- Request bodies, queries, and route params are validated with shared Zod schemas; unknown keys are stripped. Malformed JSON is `400 INVALID_JSON`; schema failures are `422 VALIDATION_ERROR` with field paths.
- All SQL is parameterized. Prisma ORM queries are used for CRUD; raw SQL uses tagged `Prisma.sql` templates.
- Full-text search input is normalized to Unicode letters/digits (max 12 tokens of 48 characters) and emitted as a prefix `tsquery` (`token:* & …`), so `tsquery` operator injection is structurally impossible.
- JSON bodies share a 1 MB limit (`express.json`); uploads cap the file itself at 2 MB (`multer` memory storage limit).
- Avatar and cover URLs are restricted to `http(s)` URLs or empty strings — no `javascript:`, `data:`, or protocol-relative values.
- Markdown rendering uses `react-markdown` (no raw HTML) with `rehype-highlight`; search snippets are rendered as React text nodes with `«…»` highlights, never as HTML. RSS/sitemap output is XML-escaped.

### File uploads

- Uploads require authentication, are rate limited (20/min/IP), accept only `multipart/form-data` with a `file` field, and cap size at 2 MB (`413 FILE_TOO_LARGE`).
- Client filename and MIME type are ignored. The content must match a magic-byte signature for PNG, JPEG, GIF, or WebP; everything else — including SVG and HTML masquerading as an image — is rejected with `422 UNSUPPORTED_IMAGE`.
- Files are stored in the Postgres `Upload` table under random UUID names with an extension derived from the detected type. Only validated raster signatures are served back, with a fixed `Content-Type` map, `X-Content-Type-Options: nosniff`, `Cache-Control: public, max-age=31536000, immutable`, and `Cross-Origin-Resource-Policy: cross-origin`.
- Serving validates the filename against `^[0-9a-f-]{36}\.(png|jpg|webp|gif)$` before querying the database, so path traversal is not possible; unknown files are `404`.

### Scheduled jobs and cron

- Publishing a story runs follower notification fan-out inline; failures leave the durable job row pending for retry.
- `GET /api/cron/jobs` requires `Authorization: Bearer <CRON_SECRET>` compared in constant time (`timingSafeEqual`), and denies all requests when `CRON_SECRET` is unset. `CRON_SECRET` must be at least 16 characters when configured. Vercel Cron sends the header automatically from the project environment.

### Abuse resistance

- In-memory fixed-window rate limits: 300 req/min broadly, signup 10 / 15 min, signin 20 / 15 min, story writes 20/min, uploads 20/min, keyed by client IP. `RATE_LIMIT_ENABLED=false` disables them for load tests.
- Responses never reveal whether an email exists during sign-up beyond the necessary uniqueness validation; sign-in failures return a generic invalid-credentials error.
- Body limits and JSON parse failures are handled before hitting services.

### Headers, transport, and configuration

- `helmet()` sets `X-Content-Type-Options: nosniff`, frame denial (`X-Frame-Options`), `Referrer-Policy`, and related headers. `Cross-Origin-Resource-Policy` is left to the uploads route (see above), and helmet's default CSP is disabled so the Scalar docs page can load its pinned CDN script.
- Every response carries `X-Request-Id` (caller-supplied ids are echoed for tracing).
- Cache policy defaults credentialed and user-specific responses to `private, no-store`; only anonymous public GETs (posts, search, tags, public profiles) receive a short shared-cache window with `Vary: Origin, Cookie, Authorization`.
- `loadConfig` validates configuration and fails fast on unsafe combinations (short/missing `JWT_SECRET` in production, `SameSite=None` without `Secure`, weak production bcrypt cost, invalid URLs/ports, configured `CRON_SECRET` shorter than 16 characters).
- Structured JSON logs include method, path, status, duration, and request id; they do not log bodies, cookies, tokens, or passwords.
- Dependencies are locked with `package-lock.json`; CI builds from `npm ci` and a clean Postgres container.

## Known limitations & deployment guidance

These are conscious trade-offs for a single-instance reference deployment (see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and the ADRs). If you deploy Inkwell publicly, account for them:

- **In-memory rate limiter.** Buckets are per process; multiple API replicas do not share counters. Put a shared limiter (Redis token bucket) or an edge/WAF rate limit in front for production.
- **Postgres-stored uploads.** Image bytes live in the `Upload` table (`bytea`) so uploads work on Vercel's ephemeral serverless filesystem with no extra storage service, but this grows database size/backups/egress and has no CDN. Uploaded images are not re-encoded: magic-byte validation verifies the container signature, not full image well-formedness, and metadata is preserved. Add an image-processing pass (`sharp`) and object storage for higher-assurance or high-volume deployments.
- **Serverless job scheduling.** Publish notifications run inline and Vercel Cron drains retries/housekeeping once daily; there is no sub-minute background processing without a resident worker or external scheduler.
- **No email verification or self-service password reset.** Accounts have no verified email flow; contact and recovery flows are roadmap items. Do not treat sign-up emails as verified identities.
- **No MFA or step-up authentication.** A stolen session token is valid until expiry or revocation; users can revoke sessions from Settings → Security.
- **No Content-Security-Policy yet.** Helmet's CSP is disabled because the Scalar reference page at `/api/docs` loads a pinned CDN script and an inline bootstrap; add a tailored CSP (or self-host Scalar) before high-profile deployments.
- **Remote database latency / TLS.** Use a TLS-enforcing connection string (`sslmode=require` or stricter) for hosted Postgres and keep database credentials out of version control.
- **Compose defaults are for local evaluation.** `docker-compose.yml` ships development-grade defaults (including a placeholder `JWT_SECRET`). Override `JWT_SECRET`, `APP_URL`, `PUBLIC_API_URL`, `CORS_ORIGIN`, `COOKIE_SECURE`, and `COOKIE_SAMESITE`, and terminate TLS in front of nginx/API before exposing anything.
- **Seeded demo accounts use a public password (`password123`).** Never run `db:seed` against a public production database, or delete/rotate those accounts immediately if you do.
- **OpenAPI and operational endpoints.** `/metrics`, `/api/docs`, and `/api/openapi.yaml` are unauthenticated; restrict them at the edge if you consider them sensitive, and note `/metrics` may reveal traffic levels and job counts.
- **Error reporting.** There is no third-party error tracker; unexpected errors are logged to stdout as JSON.

## Hardening checklist for self-hosters

- [ ] Set a unique, high-entropy `JWT_SECRET` (≥ 32 characters; `openssl rand -base64 48`) and rotate it to invalidate every session.
- [ ] Use a TLS-enforcing `DATABASE_URL` and a least-privilege database role.
- [ ] Set `COOKIE_SECURE=true`; for cross-site web/API origins use `COOKIE_SAMESITE=None` with HTTPS and a strict `CORS_ORIGIN` allow-list. Prefer same-origin reverse proxying.
- [ ] Set `NODE_ENV=production`, `BCRYPT_ROUNDS=12` (or higher), and `RATE_LIMIT_ENABLED=true`.
- [ ] Put an edge rate limit / WAF in front of `/api/v1/auth/*`, `/api/v1/uploads/*`, and search.
- [ ] Set a high-entropy `CRON_SECRET` (≥ 16 characters) so Vercel Cron can call `/api/cron/jobs`; leave it unset to disable the endpoint.
- [ ] Back up the database (now including uploaded media in `Upload.data`) with encryption and access controls.
- [ ] Restrict `/metrics` and `/api/docs` at the proxy if they should not be public.
- [ ] For high media volume or multi-instance deployments, move uploads to object storage and rate limits/session cache to Redis.

## Dependency and secret hygiene

- Keep dependencies current (`npm audit`, Dependabot/Renovate) and review lockfile changes in PRs.
- The only open `npm audit` findings (as of the last dependency refresh) are four `high` advisories in the Prisma 6 CLI toolchain: `prisma` → `@prisma/config` → `deepmerge-ts` and `effect`. They are reachable only when loading Prisma CLI configuration, not from `@prisma/client` in the running API or worker, and the fix is a coordinated major upgrade to Prisma 8. Until then, treat `prisma` CLI execution as a maintainer-only, trusted-input task.
- Do not commit real `.env` files, database URLs, or tokens. Local environment files (including `.env.vercel`) are git-ignored by default; `.env.vercel.example` documents the required keys without values.

Thank you for helping keep Inkwell and its users safe.
