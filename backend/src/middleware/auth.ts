import type { Request, RequestHandler } from "express";
import { SESSION_COOKIE, readSessionToken } from "../lib/auth";
import { ApiError } from "../lib/errors";
import type { AppDeps, AuthSource } from "../types";

interface Credentials {
  token: string;
  source: AuthSource;
}

function extractCredentials(req: Request): Credentials | null {
  const authorization = req.get("authorization");
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    const token = authorization.slice(7).trim();
    if (token) return { token, source: "bearer" };
  }
  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  const cookie = cookies?.[SESSION_COOKIE];
  if (cookie) return { token: cookie, source: "cookie" };
  return null;
}

/** How stale a session's `lastSeenAt` may get before we write an update. */
const ACTIVITY_REFRESH_MS = 60_000;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Populates `req.auth` when a valid, unrevoked session is present, but lets
 * anonymous requests through. Public pages use this to personalise likes,
 * bookmarks, and "following" state.
 */
export function createOptionalAuth({ prisma, config }: AppDeps): RequestHandler {
  return async (req, _res, next) => {
    try {
      const credentials = extractCredentials(req);
      if (credentials) {
        const payload = await readSessionToken(credentials.token, config.jwtSecret);
        if (payload) {
          const session = await prisma.session.findUnique({
            where: { id: payload.sessionId },
            select: {
              id: true,
              userId: true,
              expiresAt: true,
              revokedAt: true,
              lastSeenAt: true,
            },
          });
          const now = new Date();
          if (
            session &&
            session.userId === payload.userId &&
            session.revokedAt === null &&
            session.expiresAt > now
          ) {
            req.auth = {
              userId: session.userId,
              sessionId: session.id,
              source: credentials.source,
            };

            // Lightweight activity tracking: at most one write per minute per session.
            if (now.getTime() - session.lastSeenAt.getTime() > ACTIVITY_REFRESH_MS) {
              void prisma.session
                .update({ where: { id: session.id }, data: { lastSeenAt: now } })
                .catch(() => undefined);
            }
          }
        }
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Rejects anonymous callers, protects cookie-authenticated mutations from
 * cross-origin requests, and requires the session resolved by `optionalAuth`.
 */
export function createRequireAuth({ config }: AppDeps): RequestHandler {
  return (req, _res, next) => {
    const auth = req.auth;
    if (!auth) {
      next(ApiError.unauthorized("Your session has expired. Please sign in again."));
      return;
    }

    if (auth.source === "cookie" && !SAFE_METHODS.has(req.method)) {
      const origin = req.get("origin");
      if (origin && !config.corsOrigins.includes(origin.replace(/\/$/, ""))) {
        next(ApiError.forbidden("This origin is not allowed to perform that action."));
        return;
      }
    }

    next();
  };
}
