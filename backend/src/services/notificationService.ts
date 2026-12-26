import type { NotificationItem, NotificationListResponse, NotificationType } from "@inkwell/common";
import type { Prisma, PrismaClient } from "@prisma/client";
import { ApiError } from "../lib/errors";
import { publicAuthorSelect, type PublicAuthorRow } from "../lib/serializers";

type NotificationClient = PrismaClient | Prisma.TransactionClient;

export interface CreateNotificationInput {
  type: NotificationType;
  recipientId: string;
  actorId: string;
  postId?: string | null;
  commentId?: string | null;
  dedupeKey?: string | null;
}

/**
 * Creates a notification idempotently. `dedupeKey` conflicts are swallowed by
 * `ON CONFLICT DO NOTHING`, which keeps retried jobs and like/unlike/like
 * toggles from spamming a writer. Self-notifications are always skipped.
 */
export async function createNotification(
  client: NotificationClient,
  input: CreateNotificationInput,
): Promise<boolean> {
  if (input.recipientId === input.actorId) return false;
  const result = await client.notification.createMany({
    data: [
      {
        type: input.type,
        recipientId: input.recipientId,
        actorId: input.actorId,
        postId: input.postId ?? null,
        commentId: input.commentId ?? null,
        dedupeKey: input.dedupeKey ?? null,
      },
    ],
    skipDuplicates: true,
  });
  return result.count > 0;
}

export async function countUnreadNotifications(
  prisma: PrismaClient,
  userId: string,
): Promise<number> {
  return prisma.notification.count({ where: { recipientId: userId, readAt: null } });
}

const notificationSelect = {
  id: true,
  type: true,
  readAt: true,
  createdAt: true,
  actor: { select: publicAuthorSelect },
  post: { select: { slug: true, title: true } },
  comment: { select: { id: true, content: true } },
} satisfies Prisma.NotificationSelect;

interface NotificationRow {
  id: string;
  type: NotificationType;
  readAt: Date | null;
  createdAt: Date;
  actor: PublicAuthorRow;
  post: { slug: string; title: string } | null;
  comment: { id: string; content: string } | null;
}

function excerpt(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}…`;
}

function toNotificationItem(row: NotificationRow): NotificationItem {
  return {
    id: row.id,
    type: row.type,
    read: row.readAt !== null,
    createdAt: row.createdAt.toISOString(),
    actor: {
      id: row.actor.id,
      name: row.actor.name,
      username: row.actor.username,
      bio: row.actor.bio,
      avatarUrl: row.actor.avatarUrl,
    },
    post: row.post,
    comment: row.comment ? { id: row.comment.id, excerpt: excerpt(row.comment.content) } : null,
  };
}

export async function listNotifications(
  prisma: PrismaClient,
  userId: string,
  params: { page: number; limit: number; unreadOnly?: boolean },
): Promise<NotificationListResponse> {
  const where: Prisma.NotificationWhereInput = {
    recipientId: userId,
    ...(params.unreadOnly ? { readAt: null } : {}),
  };

  const [rows, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      select: notificationSelect,
    }),
    prisma.notification.count({ where }),
    countUnreadNotifications(prisma, userId),
  ]);

  const totalPages = Math.ceil(total / params.limit);
  return {
    data: (rows as NotificationRow[]).map(toNotificationItem),
    meta: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages,
      hasMore: params.page < totalPages,
    },
    unreadCount,
  };
}

export async function markNotificationRead(
  prisma: PrismaClient,
  notificationId: string,
  userId: string,
): Promise<number> {
  const row = await prisma.notification.findFirst({
    where: { id: notificationId, recipientId: userId },
    select: { id: true, readAt: true },
  });
  if (!row) throw ApiError.notFound("That notification no longer exists.");
  if (row.readAt === null) {
    await prisma.notification.update({
      where: { id: row.id },
      data: { readAt: new Date() },
    });
  }
  return countUnreadNotifications(prisma, userId);
}

export async function markAllNotificationsRead(
  prisma: PrismaClient,
  userId: string,
): Promise<{ updated: number; unreadCount: number }> {
  const result = await prisma.notification.updateMany({
    where: { recipientId: userId, readAt: null },
    data: { readAt: new Date() },
  });
  return { updated: result.count, unreadCount: 0 };
}
