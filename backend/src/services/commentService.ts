import type { PrismaClient } from "@prisma/client";
import type { CommentInput, CommentListResponse, CommentNode } from "@inkwell/common";
import { ApiError } from "../lib/errors";
import {
  publicAuthorSelect,
  toCommentTree,
  type CommentRow,
} from "../lib/serializers";
import { createNotification } from "./notificationService";

async function findPostForComments(
  prisma: PrismaClient,
  slug: string,
  viewerId?: string,
): Promise<{ id: string; authorId: string; published: boolean }> {
  const post = await prisma.post.findUnique({
    where: { slug },
    select: { id: true, published: true, authorId: true },
  });
  if (!post || (!post.published && post.authorId !== viewerId)) {
    throw ApiError.notFound("That story doesn't exist or was removed.");
  }
  return post;
}

export async function listComments(
  prisma: PrismaClient,
  slug: string,
  viewerId?: string,
): Promise<CommentListResponse> {
  const post = await findPostForComments(prisma, slug, viewerId);
  const rows: CommentRow[] = await prisma.comment.findMany({
    where: { postId: post.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      content: true,
      parentId: true,
      createdAt: true,
      author: { select: publicAuthorSelect },
    },
  });
  return { data: toCommentTree(rows), total: rows.length };
}

export async function addComment(
  prisma: PrismaClient,
  slug: string,
  userId: string,
  input: CommentInput,
): Promise<CommentNode> {
  const post = await findPostForComments(prisma, slug, userId);
  if (!post.published) {
    throw ApiError.unprocessable("STORY_NOT_PUBLISHED", "Publish this story before inviting comments.");
  }

  let parentAuthorId: string | null = null;
  if (input.parentId) {
    const parent = await prisma.comment.findUnique({
      where: { id: input.parentId },
      select: { postId: true, authorId: true },
    });
    if (!parent || parent.postId !== post.id) {
      throw ApiError.unprocessable("INVALID_PARENT", "The comment you're replying to no longer exists.");
    }
    parentAuthorId = parent.authorId;
  }

  const row: CommentRow = await prisma.comment.create({
    data: {
      content: input.content,
      postId: post.id,
      authorId: userId,
      parentId: input.parentId ?? null,
    },
    select: {
      id: true,
      content: true,
      parentId: true,
      createdAt: true,
      author: { select: publicAuthorSelect },
    },
  });

  // Replies notify the parent's author (the more specific event) and top-level
  // comments notify the story's author. `createNotification` skips self-notifies
  // and de-duplicates, so a reply to the story author produces exactly one alert.
  if (parentAuthorId) {
    await createNotification(prisma, {
      type: "REPLY",
      recipientId: parentAuthorId,
      actorId: userId,
      postId: post.id,
      commentId: row.id,
      dedupeKey: `comment:${row.id}:${parentAuthorId}`,
    });
  }
  await createNotification(prisma, {
    type: "COMMENT",
    recipientId: post.authorId,
    actorId: userId,
    postId: post.id,
    commentId: row.id,
    dedupeKey: `comment:${row.id}:${post.authorId}`,
  });

  return toCommentTree([row])[0]!;
}

export async function deleteComment(
  prisma: PrismaClient,
  commentId: string,
  userId: string,
): Promise<void> {
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    select: {
      id: true,
      authorId: true,
      post: { select: { authorId: true } },
    },
  });
  if (!comment) throw ApiError.notFound("That comment no longer exists.");

  const isCommentAuthor = comment.authorId === userId;
  const isStoryAuthor = comment.post.authorId === userId;
  if (!isCommentAuthor && !isStoryAuthor) {
    throw ApiError.forbidden("You can only delete your own comments.");
  }

  await prisma.comment.delete({ where: { id: comment.id } });
}
