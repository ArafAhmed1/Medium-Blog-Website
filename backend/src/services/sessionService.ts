import type { PrismaClient } from "@prisma/client";
import type { SessionInfo } from "@inkwell/common";
import { SESSION_TTL_SECONDS } from "../lib/auth";

export interface SessionMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export async function createSessionRow(
  prisma: PrismaClient,
  userId: string,
  meta: SessionMeta = {},
): Promise<{ id: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  return prisma.session.create({
    data: {
      userId,
      expiresAt,
      ip: meta.ip ? meta.ip.slice(0, 64) : null,
      userAgent: meta.userAgent ? meta.userAgent.slice(0, 512) : null,
    },
    select: { id: true, expiresAt: true },
  });
}

interface SessionRow {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

function toSessionInfo(row: SessionRow, currentSessionId?: string): SessionInfo {
  return {
    id: row.id,
    current: row.id === currentSessionId,
    userAgent: row.userAgent,
    ip: row.ip,
    createdAt: row.createdAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

export async function listActiveSessions(
  prisma: PrismaClient,
  userId: string,
  currentSessionId?: string,
): Promise<SessionInfo[]> {
  const rows = await prisma.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: [{ lastSeenAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      userAgent: true,
      ip: true,
      createdAt: true,
      lastSeenAt: true,
      expiresAt: true,
    },
  });
  return rows.map((row) => toSessionInfo(row, currentSessionId));
}

/** Revokes one session owned by the user. Returns false when it isn't active. */
export async function revokeSession(
  prisma: PrismaClient,
  sessionId: string,
  userId: string,
): Promise<boolean> {
  const result = await prisma.session.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count > 0;
}

/** Revokes every active session for the user except the one making the request. */
export async function revokeOtherSessions(
  prisma: PrismaClient,
  userId: string,
  keepSessionId: string,
): Promise<number> {
  const result = await prisma.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      id: { not: keepSessionId },
    },
    data: { revokedAt: new Date() },
  });
  return result.count;
}
