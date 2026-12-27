# ADR 0005 — Validated image uploads with magic-byte sniffing and Postgres storage

- **Status:** Accepted (updated 2026-12-26: blobs moved from local disk to Postgres for the single-project Vercel deployment)
- **Date:** 2026-12-25
- **Deciders:** Inkwell maintainers
- **Related:** [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md#uploads), `backend/src/lib/uploads.ts`, `backend/src/routes/uploads.ts`, `backend/src/app.ts`, `frontend/src/lib/uploads.ts`

## Context

Writers upload cover images for stories and avatars for their profiles. The project must stay runnable locally and in CI with **no cloud credentials or object-storage emulator**, yet uploads are the classic unsafe surface:

- Trusting the client's `Content-Type` or filename lets an attacker store HTML/SVG that is later served from the API origin — stored XSS or malware hosting.
- Path traversal via crafted filenames can read or overwrite arbitrary files.
- Large or numerous uploads are a cheap denial-of-service vector.
- Serving user content from a different origin than the web app (or through a CDN) needs explicit cross-origin resource policy.
- Unauthenticated upload endpoints get abused for free file hosting.

## Decision

Implement a **small, hardened upload pipeline** that stores validated raster images in Postgres (the `Upload` table), serves them with immutable caching, and records only their URLs on `Post.coverImage` and `User.avatarUrl`. Postgres storage is required so the whole app can run on Vercel's ephemeral serverless filesystem with no separate backend host or object-storage credentials.

### Upload endpoint — `POST /api/v1/uploads/image`

1. **Authentication required** (`requireAuth`), rate limited (20 uploads/min per IP), and parsed with `multer` memory storage capped at `2 MB` per file (`limits.fileSize`). Oversized files get `413 FILE_TOO_LARGE`.
2. **`multipart/form-data` only**, field name `file`. Wrong content type → `422 INVALID_UPLOAD`; missing field → `422 MISSING_FILE`; empty file → `422 EMPTY_FILE`.
3. **Content is identified from magic bytes**, never from the client's filename or MIME type (`detectImageType` in `backend/src/lib/uploads.ts`):

   | Type | Signature |
   | --- | --- |
   | PNG | `89 50 4E 47 0D 0A 1A 0A` |
   | JPEG | `FF D8 FF` |
   | GIF | `GIF87a` / `GIF89a` |
   | WebP | `RIFF….WEBP` |

   Anything else — including SVG, HTML, PDF, or a script renamed `.png` — is rejected with `422 UNSUPPORTED_IMAGE`. SVG is deliberately unsupported because it can carry script and is unsafe to serve inline from the API origin.
4. **Storage.** Validated bytes are inserted into the `Upload` table (`filename` unique random UUID + extension derived from the detected type via `newUploadFilename`, `contentType`, `size`, `data bytea`, `createdAt`). The response is `201 { upload: { url, filename, contentType, size } }`, where `url` is absolute (`PUBLIC_API_URL/uploads/<filename>`) so the client can store it directly.
5. **Referencing.** `Post.coverImage` and `User.avatarUrl` store the URL string; the shared Zod schemas accept only `http(s)` URLs or the empty string, so a profile cannot point at a `javascript:` or `data:` URL.

### Serving — `GET /uploads/:filename`

- The filename must match `^[0-9a-f-]{36}\.(png|jpg|webp|gif)$` **before** any database lookup; anything else is a `404`. There is no filesystem path involved at all.
- `Content-Type` is derived from the validated extension via a fixed map (`IMAGE_CONTENT_TYPES`).
- Headers: `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff` (from global `helmet()` headers), and `Cross-Origin-Resource-Policy: cross-origin` so images can be embedded by the SPA on another origin or fronted by a CDN. The global `helmet()` call disables its default CORP (`crossOriginResourcePolicy: false`) so it does not overwrite the route's explicit `cross-origin` value.
- Uploaded blobs are immutable (UUID names are never rewritten), which makes the year-long immutable cache safe. A missing row is a `404` through the standard error envelope.

### Client

- `frontend/src/lib/uploads.ts` validates type and size before sending to fail fast, posts `FormData` with credentials, and surfaces server error codes (`UNSUPPORTED_IMAGE`, `FILE_TOO_LARGE`, …) as toasts. WritePage uses it for covers, Settings for avatars.

### Deployment

- Vercel: uploads and the API share the single project/function; Neon Postgres stores the blobs, so no filesystem or second backend host is needed.
- Docker Compose: API and worker share the Postgres database; no uploads volume is mounted.
- Local dev: same `Upload` table in the development database; Vite proxies `/uploads` to the API.
- Tests: integration tests assert the `Upload` row contains the exact bytes, and `resetDatabase` truncates `Upload` between tests.

## Alternatives considered

| Option | Why not (yet) |
| --- | --- |
| S3 / R2 with presigned uploads + CDN | The right end state for large media volumes, but requires cloud accounts, credentials, bucket policy, and an emulator or mocks for tests. Kept as the explicit evolution path; the URL-on-model design makes the swap non-breaking. |
| Local disk (`UPLOAD_DIR`) | Simplest locally, but lost on every Vercel/serverless invocation and not shared across replicas; cannot deliver the all-on-Vercel requirement. |
| Store image bytes in PostgreSQL (`bytea`) | **Chosen for now.** Bloats the database, backups, and replication stream and has no CDN, but is safe, transactional, works on Vercel out of the box, and needs no extra service. The 2 MB cap bounds per-object cost. |
| Rely on client `Content-Type` / extension checks | Trivially bypassed with `curl`; stored XSS or arbitrary file hosting. |
| Accept SVG | Active content, script-capable; not worth the sanitisation burden for cover images. |
| Re-encode every image with `sharp` | Strongest defence (strips EXIF, destructively neutralises polyglots, produces thumbnails), but adds a native dependency and image-processing CPU to the API. Recommended next hardening step. |
| Generic object-store abstraction with a local driver | Premature abstraction for a single backend; the `saveUpload`/URL seam is small enough to replace directly. |

## Consequences

**Positive**

- Safe by default with zero cloud dependencies: stored content is verified to be a raster image and is always served as `image/*` with `nosniff` and an explicit filename allow-list.
- UUID filenames make enumeration of other users' uploads impractical and allow immutable caching.
- Upload validation is unit-tested at the byte level (`detectImageType`) and integration-tested for accepted formats, disguised HTML/polyglots, oversized payloads, auth, and path traversal.
- The database stores plain URLs, so moving to object storage later does not change the data model.

**Negative / trade-offs**

- **Database bloat.** `Upload.data` increases Postgres storage, backup size, and replication/egress; there is no CDN offload. Database backups now include user media and must be protected accordingly.
- **No image processing.** Files are stored byte-for-byte: no resizing, thumbnails, EXIF stripping, or decompression-bomb protection beyond the 2 MB cap. Magic-byte checks confirm the container signature, not that the entire file is a well-formed image.
- No quota per user beyond the rate limit, and no orphan cleanup when a story or avatar reference is replaced or a post is deleted.
- Files are served from the API origin; if `PUBLIC_API_URL` shares a site with cookies, `Content-Disposition`/CSP should be reviewed for stricter isolation (currently images render inline).
- `PUBLIC_API_URL` must be configured correctly (on Vercel, the same `https://<project>.vercel.app` origin), otherwise stored URLs point at the wrong host.

## Follow-ups

- Add an image-processing pass (`sharp`): decode, auto-rotate, strip metadata, reject invalid full decodes, emit a bounded thumbnail; then optionally raise the size cap.
- Move to S3/R2 presigned uploads with CDN delivery and keep the same stored URL contract.
- Add a `prune-uploads` job that deletes `Upload` rows unreferenced by any `Post.coverImage` or `User.avatarUrl` after a grace period, and enforce per-user storage quotas.
- Per-user storage quotas and explicit `Content-Security-Policy` on `/uploads/*`.
