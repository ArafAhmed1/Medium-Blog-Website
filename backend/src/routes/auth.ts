import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  changePasswordInput,
  signinInput,
  signupInput,
  type SessionListResponse,
  type SessionUser,
} from "@inkwell/common";
import type { AppConfig } from "../config";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  createSessionToken,
  hashPassword,
  verifyPassword,
} from "../lib/auth";
import { ApiError } from "../lib/errors";
import { sessionUserSelect, toSessionUser, type SessionUserRow } from "../lib/serializers";
import { parseJson, parseParam } from "../lib/validation";
import { createOptionalAuth, createRequireAuth } from "../middleware/auth";
import {
  createSessionRow,
  listActiveSessions,
  revokeOtherSessions,
  revokeSession,
} from "../services/sessionService";
import type { AppDeps } from "../types";

const sessionIdSchema = z.uuid("Invalid session identifier.");

function cookieOptions(config: AppConfig) {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    // Express/cookie expects lowercase SameSite values and serializes them canonically.
    sameSite: config.cookieSameSite.toLowerCase() as "lax" | "strict" | "none",
    path: "/",
  } as const;
}

function headerValue(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function requestMeta(req: Request): { ip: string | null; userAgent: string | null } {
  const forwarded = headerValue(req, "x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || headerValue(req, "x-real-ip") || null;
  return { ip, userAgent: headerValue(req, "user-agent") ?? null };
}

async function startSession(
  deps: AppDeps,
  req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  const session = await createSessionRow(deps.prisma, userId, requestMeta(req));
  const token = await createSessionToken(userId, session.id, deps.config.jwtSecret);
  // Express expects `maxAge` in milliseconds and converts it to `Max-Age` seconds.
  res.cookie(SESSION_COOKIE, token, {
    ...cookieOptions(deps.config),
    maxAge: SESSION_TTL_SECONDS * 1000,
  });
}

function clearSessionCookie(res: Response, config: AppConfig): void {
  // Explicitly expire the cookie with `Max-Age=0` (res.clearCookie only sets a
  // past `Expires` date, which is harder for clients and tests to assert on).
  res.cookie(SESSION_COOKIE, "", {
    ...cookieOptions(config),
    maxAge: 0,
  });
}

export function createAuthRouter(deps: AppDeps): Router {
  const { prisma, config } = deps;
  const router = Router();
  const requireAuth = createRequireAuth(deps);

  // Resolves an existing session (if any) before every auth route. This is what
  // lets `/auth/me` see the caller and lets `/auth/signout` revoke the right row.
  router.use(createOptionalAuth(deps));

  router.post("/signup", async (req, res) => {
    const input = parseJson(req, signupInput);

    const existing = await prisma.user.findFirst({
      where: { OR: [{ email: input.email }, { username: input.username }] },
      select: { email: true, username: true },
    });
    if (existing) {
      if (existing.email === input.email) {
        throw ApiError.conflict("EMAIL_TAKEN", "An account with this email already exists.");
      }
      throw ApiError.conflict("USERNAME_TAKEN", "That username is already taken.");
    }

    const passwordHash = await hashPassword(input.password, config.bcryptRounds);
    try {
      const user = await prisma.user.create({
        data: {
          email: input.email,
          username: input.username,
          name: input.name,
          passwordHash,
        },
        select: sessionUserSelect,
      });
      await startSession(deps, req, res, user.id);
      res.status(201).json({ user: toSessionUser(user) });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw ApiError.conflict("ACCOUNT_EXISTS", "That email or username is already in use.");
      }
      throw error;
    }
  });

  router.post("/signin", async (req, res) => {
    const input = parseJson(req, signinInput);
    const user = await prisma.user.findUnique({
      where: { email: input.email },
      select: { ...sessionUserSelect, passwordHash: true },
    });

    const valid = user ? await verifyPassword(input.password, user.passwordHash) : false;
    if (!user || !valid) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    }

    await startSession(deps, req, res, user.id);
    const { passwordHash: _passwordHash, ...safeUser } = user;
    res.json({ user: toSessionUser(safeUser as SessionUserRow) });
  });

  router.post("/signout", async (req, res) => {
    const sessionId = req.auth?.sessionId;
    if (sessionId) {
      await prisma.session
        .updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } })
        .catch(() => undefined);
    }
    clearSessionCookie(res, config);
    res.status(204).end();
  });

  router.get("/me", requireAuth, async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      select: sessionUserSelect,
    });
    if (!user) throw ApiError.unauthorized();
    res.json({ user: toSessionUser(user) });
  });

  router.get("/sessions", requireAuth, async (req, res) => {
    const data = await listActiveSessions(prisma, req.auth!.userId, req.auth!.sessionId);
    const response: SessionListResponse = { data };
    res.json(response);
  });

  router.post("/sessions/revoke-others", requireAuth, async (req, res) => {
    const revoked = await revokeOtherSessions(prisma, req.auth!.userId, req.auth!.sessionId);
    res.json({ revoked });
  });

  router.delete("/sessions/:id", requireAuth, async (req, res) => {
    const auth = req.auth!;
    const id = parseParam(req, "id", sessionIdSchema);
    const revoked = await revokeSession(prisma, id, auth.userId);
    if (!revoked) {
      throw ApiError.notFound("That session is no longer active.");
    }
    if (id === auth.sessionId) {
      clearSessionCookie(res, config);
    }
    res.status(204).end();
  });

  router.post("/change-password", requireAuth, async (req, res) => {
    const auth = req.auth!;
    const input = parseJson(req, changePasswordInput);

    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: { id: true, passwordHash: true },
    });
    if (!user) throw ApiError.unauthorized();

    const valid = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!valid) {
      throw ApiError.unprocessable(
        "INVALID_CURRENT_PASSWORD",
        "Your current password is incorrect.",
        [{ path: "currentPassword", message: "Your current password is incorrect." }],
      );
    }

    const passwordHash = await hashPassword(input.newPassword, config.bcryptRounds);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
    // Every other device is signed out; the current session keeps working.
    const revokedOtherSessions = await revokeOtherSessions(prisma, user.id, auth.sessionId);

    res.json({ changed: true, revokedOtherSessions } satisfies {
      changed: boolean;
      revokedOtherSessions: number;
      user?: SessionUser;
    });
  });

  return router;
}
