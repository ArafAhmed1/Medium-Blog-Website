# ADR 0004 — Shared Zod contracts in an `@inkwell/common` workspace

- **Status:** Accepted
- **Date:** 2026-12-25
- **Deciders:** Inkwell maintainers
- **Related:** [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md), `common/src/index.ts`, `backend/src/lib/validation.ts`, `frontend/src/lib/api.ts`

## Context

The API (Express + Prisma) and the web client (React + TanStack Query) live side by side in one repository and exchange dozens of request/response shapes: auth payloads, story create/update, comments, profile updates, notifications, search results, uploads, and sessions.

Without a shared contract, three kinds of drift appear quickly:

- **Type drift** — the client thinks a field is optional or a number while the server sends something else.
- **Rule drift** — password length, title limits, or URL validation differ between the form and the API, so the client accepts input the server rejects (or blocks valid input).
- **Enum/shape drift** — a new notification type or search result key is added on the server and forgotten in the client.

Hand-maintained duplicate types and hand-written OpenAPI generation both solve part of this at the cost of a codegen step or a second source of truth.

## Decision

Create a third npm workspace, **`@inkwell/common`**, containing Zod schemas and the TypeScript DTO types inferred from them. It is the single source of truth for request payloads, response shapes, and shared limits.

- **Schemas** (Zod, exported from `common/src/index.ts`): `usernameSchema`, `emailSchema`, `passwordSchema`, `tagSchema`, `signupInput`, `signinInput`, `changePasswordInput` (refines “new password must differ from current”), `updateProfileInput` (requires at least one field; validates `avatarUrl`), `createPostInput` / `updatePostInput` (title ≤ 120, content ≤ 100 000, excerpt ≤ 240, up to 5 tags, `coverImage` restricted to `http(s)` URLs), `commentInput`, and `postTabSchema`.
- **Types**: input types are inferred from the schemas (`SignupInput`, `ChangePasswordInput`, `CreatePostPayload`, …), and every response DTO the API returns and the client consumes — `SessionUser`, `PostSummary`, `PostDetail`, `PostListResponse`, `CommentNode`, `NotificationItem`, `NotificationListResponse`, `SearchResponse`, `SessionListResponse`, `UploadResponse`, `ApiErrorPayload`, and friends — is exported as a TypeScript interface from the same package. The backend's serializers and route handlers are annotated against these types, so a response that drifts fails `tsc` on the server; the client consumes the identical definitions.
- **Server use**: `parseJson`, `parseQuery`, and `parseParam` (`backend/src/lib/validation.ts`) parse input with the shared schemas; a failure becomes `validationError` → the uniform error envelope `422 { error: { code: "VALIDATION_ERROR", message, details: [{ path, message }] } }`. Unknown keys are stripped by Zod's default object behaviour.
- **Client use**: the API wrapper and hooks import the same DTO types for end-to-end type safety; forms reuse the exported rules (e.g. the change-password form mirrors the same length and “must differ” checks before calling the API).
- **Build**: `common` compiles with `tsc` to `dist/` (ESM JavaScript + `.d.ts`), consumed by both backend (`tsx`/`tsup`) and frontend (Vite). `npm run build -w common` runs before backend/frontend builds in Docker and CI; `tsc -b` project references and Vitest resolve it through the workspace symlink.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Duplicated TypeScript types in `backend` and `frontend` | Guaranteed drift; every contract change is a two-place edit with no compiler help across packages. |
| tRPC | End-to-end types without codegen, but couples the client to server implementation, makes a public REST/OpenAPI surface and bearer-token API clients second-class, and adds a large framework dependency for a small surface. |
| OpenAPI-first with generated clients and server validators | Single contract, but adds a code generator to the build, generated code to review, and an awkward authoring loop. Kept as the evolution path for the published spec. |
| Runtime-only validation on the server, types via `declare` files | Still two sources of truth and no shared constraints. |
| Path aliases directly to TypeScript sources instead of a built package | Fragile across `tsx`, `tsup`, Vite, Vitest, and Docker builds; a proper built workspace is predictable everywhere. |

## Consequences

**Positive**

- One change to a schema or limit propagates to API validation, server types, client types, and client-side checks; `npm run typecheck` fails across the monorepo when anything falls out of sync.
- Request validation and error details are uniform, which makes the client's `ApiError` handling simple and predictable.
- No code generation step: Zod schemas are ordinary TypeScript that reviewers can read and test (`common/src/index.test.ts` covers edge cases).
- The shared package is small and dependency-light (only `zod`), so both runtimes consume it without friction.

**Negative / trade-offs**

- **Build ordering.** `common` must be built before backend type-check, tests, or bundling. This is documented in the README and encoded in `package.json`, the Dockerfiles, and CI.
- A single-version contract can make breaking changes feel heavier: in a multi-repo world this would require versioning/dual publishing. Here all three packages ship together, so lockstep is intentional.
- The shared request schemas are the only Zod-validated layer; response DTOs are TypeScript interfaces checked by the compiler (server serializers and client hooks) rather than runtime-validated on the client, so a server bug that violates its own declared response type is caught by tests, not by the browser at runtime.
- `backend/openapi.yaml` is written by hand for external consumers and can drift from the Zod schemas; the integration suite asserts that key paths are documented, but not that every field matches.
- Zod schemas strip unknown fields silently by default; that is desired for forward compatibility, but means a typo in a client payload can be dropped without an error (covered by response typing and tests rather than strict schemas).

## Follow-ups

- Generate `openapi.yaml` from the Zod schemas (e.g. via `zod-to-openapi`) and keep hand-written prose in the route metadata.
- Add shared schema tests whenever a limit or regex changes; keep `common` free of runtime-specific dependencies (no Node or DOM APIs).
- Expand documented examples on response schemas so the published reference improves without a second hand-written contract.
