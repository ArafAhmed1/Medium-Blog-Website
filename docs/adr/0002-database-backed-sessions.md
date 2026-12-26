# ADR 0002 — Database-backed sessions behind a signed session cookie

- **Status:** Accepted
- **Date:** 2026-12-25
- **Deciders:** Inkwell maintainers
- **Related:** [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md#authentication--sessions), `backend/src/services/sessionService.ts`, `backend/src/lib/auth.ts`, `backend/src/middleware/auth.ts`, `backend/src/routes/auth.ts`

## Context

Inkwell supports three security expectations that a purely stateless JWT cannot satisfy:

1. **Immediate sign-out and revocation.** Logging out, or revoking a lost laptop, must invalidate that device's session now — not when a token expires.
2. **Active-device management.** Users can list their active sessions with device, IP, sign-in time, and last-seen time, revoke one, or sign out everywhere else.
3. **Password rotation.** Changing a password should invalidate every other device automatically.

At the same time the client is a browser SPA (same-origin cookies in development via Vite proxy and in production via nginx), and CLI/API consumers should still be able to authenticate with a bearer token.

## Decision

Use **opaque server-side sessions persisted in PostgreSQL**, referenced by a short signed JWT so invalid tokens are rejected before touching the database.

- **Storage.** A `Session` row records `id` (UUID), `userId`, `userAgent` (≤ 512 chars), `ip` (≤ 64 chars), `createdAt`, `lastSeenAt`, `expiresAt`, `revokedAt`. Indexes on `(userId)` and `(expiresAt)`.
- **Token.** On sign-up/sign-in, the API inserts a session row and signs an HS256 JWT with `sub` (user id) and `sid` (session id) using `JWT_SECRET`, expiring after 7 days (`SESSION_TTL_SECONDS`). The same token is returned as the `inkwell_session` cookie — `HttpOnly`, `Path=/`, `SameSite` and `Secure` from configuration, `Max-Age` — and also works verbatim as `Authorization: Bearer <token>` for API clients.
- **Verification.** `optionalAuth` (mounted broadly) and `requireAuth` verify the signature and expiry first (`jsonwebtoken`), then load the session by `sid` and require that it exists, belongs to `sub`, has `revokedAt = null`, and has `expiresAt > now`. Successful authentication refreshes `lastSeenAt` at most once per minute, fire-and-forget, so request latency does not pay for it.
- **Lifecycle operations.**
  - `POST /auth/signout` revokes the current session and clears the cookie.
  - `GET /auth/sessions` lists active sessions for the caller, newest activity first, flagging `current: true`.
  - `DELETE /auth/sessions/:id` revokes one session **owned by the caller**; another user's id is indistinguishable from a missing one (`404`). Revoking the current session also clears the cookie.
  - `POST /auth/sessions/revoke-others` revokes every active session except the caller's and returns the count.
  - `POST /auth/change-password` verifies the current password, updates the bcrypt hash, and revokes all other active sessions in the same request; the caller's session survives, other `revokedOtherSessions` is returned.
- **Browser hardening.** Cookie-authenticated unsafe methods (`POST`/`PUT`/`PATCH`/`DELETE`) from an `Origin` header that is not in the allowed list are rejected with `403`, complementing `SameSite` and the credentialed CORS allow-list.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Stateless JWT with no server table | Cannot revoke or list sessions; password change leaves old tokens valid until expiry; demoting or banning a user does not take effect promptly. |
| Opaque random tokens stored hashed in the database | Equally revocable and arguably simpler, but the signed envelope lets obviously invalid/expired tokens fail without a database round-trip, and leaves room for stateless claims (e.g. token version) later. |
| Redis session store | Fast, but adds a stateful dependency and a second source of truth; Postgres already has to be reachable for every other request. |
| Short-lived access token + rotating refresh token | Stronger against token theft, but significantly more moving parts (refresh rotation, reuse detection, race handling) for marginal benefit here; the cookie is `HttpOnly`, `Secure` in production, and revocable server-side per request. |

## Consequences

**Positive**

- Revocation is **immediate**: sign-out, session revoke, revoke-others, and password change all take effect on the very next request on the affected device.
- Users get a real security settings screen (device labels parsed from user agent, per-session revoke, sign out everywhere else).
- One primitive serves browsers (cookie) and API clients (bearer) with identical revocation semantics.
- IP and user-agent metadata are bounded and never trusted for authorisation.

**Negative / trade-offs**

- **One primary-key lookup per authenticated request.** On a remote database this is the dominant per-request latency; acceptable at current scale, and the seam (`middleware/auth.ts`) is isolated so a short-TTL cache can be inserted later.
- Revoked and expired rows accumulate; a prune job (or partial index) is needed for long-lived deployments.
- A stolen cookie remains usable until revoked or expired; mitigations are `HttpOnly`/`Secure`/`SameSite`, short-ish 7-day lifetime, and the sessions screen for user-initiated revocation. MFA and step-up re-authentication are out of scope for now.
- `lastSeenAt` is eventually consistent (up to a minute stale), which is fine for display.

## Follow-ups

- Periodic `deleteMany` of sessions expired or revoked more than N days ago (can reuse the Postgres job queue, ADR 0003).
- Optional short-TTL cache (in-process LRU or Redis) for session lookups keyed by `sid`, invalidated on revoke.
- Bound active sessions per user and surface “new sign-in” notifications.

## Implementation notes

- `revokeSession` and `revokeOtherSessions` issue `updateMany` statements scoped by `userId`, so authorisation is enforced in SQL rather than in a read-then-write race.
- The integration suite covers: session listing and `current` flag, cross-user revocation returning `404`, self-revocation clearing the cookie, revoke-others preserving the caller, password change rejecting a wrong current password and a same-password reuse, and old sessions failing immediately after rotation.
