import type { Prisma } from "@prisma/client";
import type {
  AuthorSummary,
  CommentNode,
  PostDetail,
  PostSummary,
  SessionUser,
  TagSummary,
} from "@inkwell/common";

export const NIL_USER_ID = "00000000-0000-0000-0000-000000000000";

export const publicAuthorSelect = {
  id: true,
  name: true,
  username: true,
  bio: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

export const sessionUserSelect = {
  ...publicAuthorSelect,
  email: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

export type PublicAuthorRow = Prisma.UserGetPayload<{ select: typeof publicAuthorSelect }>;
export type SessionUserRow = Prisma.UserGetPayload<{ select: typeof sessionUserSelect }>;

export function toAuthorSummary(author: PublicAuthorRow): AuthorSummary {
  return {
    id: author.id,
    name: author.name,
    username: author.username,
    bio: author.bio,
    avatarUrl: author.avatarUrl,
  };
}

export function toSessionUser(user: SessionUserRow): SessionUser {
  return {
    ...toAuthorSummary(user),
    email: user.email,
    createdAt: user.createdAt.toISOString(),
  };
}

const postSummarySelectBase = {
  id: true,
  slug: true,
  title: true,
  excerpt: true,
  coverImage: true,
  published: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  readingTime: true,
  views: true,
  author: { select: publicAuthorSelect },
  tags: {
    select: { name: true, slug: true },
    orderBy: { name: "asc" },
  },
  _count: { select: { likes: true, comments: true } },
} satisfies Prisma.PostSelect;

const postDetailSelectBase = {
  ...postSummarySelectBase,
  content: true,
} satisfies Prisma.PostSelect;

type ViewerFields = {
  likes: Array<{ userId: string }>;
  bookmarks: Array<{ userId: string }>;
};

export type PostSummaryRow = Prisma.PostGetPayload<{
  select: typeof postSummarySelectBase;
}> &
  ViewerFields;

export type PostDetailRow = Prisma.PostGetPayload<{
  select: typeof postDetailSelectBase;
}> &
  ViewerFields;

/** Includes whether the current viewer liked/bookmarked the post — no N+1. */
export function buildPostSummarySelect(viewerId?: string) {
  const viewer = viewerId ?? NIL_USER_ID;
  return {
    ...postSummarySelectBase,
    likes: { where: { userId: viewer }, select: { userId: true }, take: 1 },
    bookmarks: { where: { userId: viewer }, select: { userId: true }, take: 1 },
  };
}

export function buildPostDetailSelect(viewerId?: string) {
  const viewer = viewerId ?? NIL_USER_ID;
  return {
    ...postDetailSelectBase,
    likes: { where: { userId: viewer }, select: { userId: true }, take: 1 },
    bookmarks: { where: { userId: viewer }, select: { userId: true }, take: 1 },
  };
}

function toTagSummaries(tags: TagSummary[]): TagSummary[] {
  return tags.map((tag) => ({ name: tag.name, slug: tag.slug }));
}

export function toPostSummary(row: PostSummaryRow): PostSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    coverImage: row.coverImage,
    published: row.published,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    readingTime: row.readingTime,
    author: toAuthorSummary(row.author),
    tags: toTagSummaries(row.tags),
    stats: {
      likes: row._count.likes,
      comments: row._count.comments,
      views: row.views,
    },
    viewer: {
      liked: row.likes.length > 0,
      bookmarked: row.bookmarks.length > 0,
    },
  };
}

export function toPostDetail(row: PostDetailRow): PostDetail {
  return {
    ...toPostSummary(row),
    content: row.content,
  };
}

export interface CommentRow {
  id: string;
  content: string;
  parentId: string | null;
  createdAt: Date;
  author: PublicAuthorRow;
}

/** Builds an arbitrarily deep reply tree from a flat, chronologically sorted list. */
export function toCommentTree(rows: CommentRow[]): CommentNode[] {
  const nodes = new Map<string, CommentNode>();
  for (const row of rows) {
    nodes.set(row.id, {
      id: row.id,
      content: row.content,
      createdAt: row.createdAt.toISOString(),
      parentId: row.parentId,
      author: toAuthorSummary(row.author),
      replies: [],
    });
  }

  const roots: CommentNode[] = [];
  for (const row of rows) {
    const node = nodes.get(row.id);
    if (!node) continue;
    const parent = row.parentId ? nodes.get(row.parentId) : undefined;
    if (parent) parent.replies.push(node);
    else roots.push(node);
  }
  return roots;
}
