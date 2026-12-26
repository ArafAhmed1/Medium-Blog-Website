import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  CreatePostPayload,
  PostDetail,
  PostListResponse,
  PostSummary,
  PostTab,
  UpdatePostPayload,
} from "@inkwell/common";
import { processJobs } from "../jobs/processor";
import { enqueueJob } from "../jobs/queue";
import { ApiError, type ErrorDetail } from "../lib/errors";
import { searchPostIds } from "../lib/search";
import {
  buildPostDetailSelect,
  buildPostSummarySelect,
  toPostDetail,
  toPostSummary,
  type PostDetailRow,
  type PostSummaryRow,
} from "../lib/serializers";
import {
  buildExcerpt,
  calculateReadingTime,
  cleanTagName,
  generatePostSlug,
  tagSlug,
} from "../lib/text";
import { createNotification } from "./notificationService";

/** Repeated reads by the same viewer inside this window don't inflate view counts. */
export const VIEW_DEDUPE_WINDOW_MS = 12 * 60 * 60 * 1000;

export type PostStatusFilter = "draft" | "published" | "all";

export interface ListPostsParams {
  viewerId?: string;
  tab?: PostTab;
  page: number;
  limit: number;
  q?: string;
  tag?: string;
  authorId?: string;
  authorUsername?: string;
  status?: PostStatusFilter;
}

export async function listPosts(
  prisma: PrismaClient,
  params: ListPostsParams,
): Promise<PostListResponse> {
  const { viewerId, page, limit } = params;

  if (params.tab === "following" && !viewerId) {
    throw ApiError.unauthorized("Sign in to see stories from writers you follow.");
  }

  const query = params.q?.trim().slice(0, 100);
  if (query) {
    return searchPosts(prisma, params, query);
  }

  const filters: Prisma.PostWhereInput[] = [];

  if (params.authorId) filters.push({ authorId: params.authorId });
  if (params.authorUsername) filters.push({ author: { username: params.authorUsername } });

  if (params.status === "draft") filters.push({ published: false });
  else if (params.status === "published") filters.push({ published: true });
  else if (params.status !== "all") filters.push({ published: true });

  if (params.tag) filters.push({ tags: { some: { slug: tagSlug(params.tag) } } });

  if (params.tab === "following" && viewerId) {
    filters.push({ author: { followers: { some: { followerId: viewerId } } } });
  }

  const where: Prisma.PostWhereInput = filters.length > 0 ? { AND: filters } : {};

  let orderBy: Prisma.PostOrderByWithRelationInput[];
  if (params.status === "draft" || params.status === "all") {
    orderBy = [{ updatedAt: "desc" }];
  } else if (params.tab === "trending") {
    orderBy = [{ likes: { _count: "desc" } }, { publishedAt: "desc" }];
  } else {
    orderBy = [{ publishedAt: "desc" }, { createdAt: "desc" }];
  }

  const [rows, total] = await Promise.all([
    prisma.post.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      select: buildPostSummarySelect(viewerId),
    }),
    prisma.post.count({ where }),
  ]);

  // The generated select is structurally identical to PostSummaryRow.
  const data = (rows as PostSummaryRow[]).map(toPostSummary);
  const totalPages = Math.ceil(total / limit);

  return {
    data,
    meta: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}

/**
 * Full-text path for `?q=`. Ranking, stemming, prefix matching and snippets
 * come from Postgres (`searchPostIds`); Prisma hydrates the matching rows so
 * viewer state (liked/bookmarked) and counts stay consistent with every feed.
 */
async function searchPosts(
  prisma: PrismaClient,
  params: ListPostsParams,
  query: string,
): Promise<PostListResponse> {
  const { viewerId, page, limit } = params;
  const published =
    params.status === "draft" ? false : params.status === "all" ? null : true;

  const ranked = await searchPostIds(prisma, {
    rawQuery: query,
    published,
    authorId: params.authorId ?? null,
    authorUsername: params.authorUsername ?? null,
    tagSlug: params.tag ? tagSlug(params.tag) : null,
    followingViewerId: params.tab === "following" ? (viewerId ?? null) : null,
    limit,
    offset: (page - 1) * limit,
  });

  const total = ranked?.total ?? 0;
  const totalPages = Math.ceil(total / limit);
  const meta = { page, limit, total, totalPages, hasMore: page < totalPages };

  if (!ranked || ranked.ids.length === 0) {
    return { data: [], meta };
  }

  const rows = await prisma.post.findMany({
    where: { id: { in: ranked.ids } },
    select: buildPostSummarySelect(viewerId),
  });
  const byId = new Map((rows as PostSummaryRow[]).map((row) => [row.id, row]));

  const data: PostSummary[] = [];
  for (const id of ranked.ids) {
    const row = byId.get(id);
    if (!row) continue;
    const summary = toPostSummary(row);
    const snippet = ranked.snippets.get(id);
    data.push(snippet ? { ...summary, snippet } : summary);
  }

  return { data, meta };
}

export async function getPostBySlug(
  prisma: PrismaClient,
  slug: string,
  options: { viewerId?: string; viewerKey?: string; incrementView?: boolean } = {},
): Promise<PostDetail> {
  const row = await prisma.post.findUnique({
    where: { slug },
    select: buildPostDetailSelect(options.viewerId),
  });

  if (!row) throw ApiError.notFound("That story doesn't exist or was removed.");

  const post = row as PostDetailRow;
  const isAuthor = Boolean(options.viewerId && options.viewerId === post.author.id);

  if (!post.published && !isAuthor) {
    // Deliberately 404 rather than 403 so drafts stay private.
    throw ApiError.notFound("That story doesn't exist or was removed.");
  }

  let viewCount = post.views;
  if (post.published && options.incrementView !== false && !isAuthor) {
    const viewerKey = options.viewerKey;
    let shouldCount = true;

    if (viewerKey) {
      // Deduplicate refreshes: one counted view per viewer key per window.
      const since = new Date(Date.now() - VIEW_DEDUPE_WINDOW_MS);
      const recent = await prisma.postView.findFirst({
        where: { postId: post.id, viewerKey, createdAt: { gte: since } },
        select: { id: true },
      });
      shouldCount = recent === null;
    }

    if (shouldCount) {
      if (viewerKey) {
        const [, updated] = await prisma.$transaction([
          prisma.postView.create({ data: { postId: post.id, viewerKey } }),
          prisma.post.update({
            where: { id: post.id },
            data: { views: { increment: 1 } },
            select: { views: true },
          }),
        ]);
        viewCount = updated.views;
      } else {
        const updated = await prisma.post.update({
          where: { id: post.id },
          data: { views: { increment: 1 } },
          select: { views: true },
        });
        viewCount = updated.views;
      }
    }
  }

  const detail = toPostDetail(post);
  detail.stats.views = viewCount;
  return detail;
}

async function resolveTagIds(tx: Prisma.TransactionClient, rawTags: string[]): Promise<string[]> {
  const deduped = new Map<string, { name: string; slug: string }>();
  for (const raw of rawTags) {
    const name = cleanTagName(raw);
    const slug = tagSlug(name);
    if (!slug || deduped.has(slug)) continue;
    deduped.set(slug, { name, slug });
  }

  const tags: Array<{ id: string }> = [];
  for (const tag of deduped.values()) {
    const row = await tx.tag.upsert({
      where: { slug: tag.slug },
      create: tag,
      update: {},
      select: { id: true },
    });
    tags.push(row);
  }
  return tags.map((tag) => tag.id);
}

/**
 * Delivers the follower fan-out immediately after publishing so serverless
 * deployments without a resident worker still notify readers. The durable job
 * row remains the source of truth: failures are retried by the worker/cron
 * endpoint and the handler's dedupeKey makes repeat runs harmless.
 */
async function processJobsInline(prisma: PrismaClient): Promise<void> {
  try {
    await processJobs(prisma, { workerId: "inline-publish", batchSize: 5 });
  } catch (error) {
    console.error(
      `Inline job processing failed; a worker or cron run will retry: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

function assertPublishable(input: { title: string; content: string }): void {
  const issues: ErrorDetail[] = [];
  if (input.title.trim().length < 3) {
    issues.push({ path: "title", message: "Published stories need a title of at least 3 characters." });
  }
  if (input.content.trim().length < 20) {
    issues.push({ path: "content", message: "Published stories need at least 20 characters of content." });
  }
  if (issues.length > 0) {
    throw ApiError.unprocessable(
      "STORY_NOT_READY",
      issues[0]?.message ?? "This story isn't ready to publish.",
      issues,
    );
  }
}

export async function createPost(
  prisma: PrismaClient,
  authorId: string,
  input: CreatePostPayload,
): Promise<PostDetail> {
  const title = input.title.trim();
  const content = input.content;
  const shouldPublish = Boolean(input.published);
  if (shouldPublish) assertPublishable({ title, content });

  const tagNames = input.tags ?? [];
  const now = new Date();
  const slug = generatePostSlug(title);

  const created = await prisma.$transaction(async (tx) => {
    const tagIds = await resolveTagIds(tx, tagNames);
    return tx.post.create({
      data: {
        slug,
        title,
        content,
        excerpt: input.excerpt?.trim() ? input.excerpt.trim() : buildExcerpt(content),
        coverImage: input.coverImage?.trim() ? input.coverImage.trim() : null,
        readingTime: calculateReadingTime(content),
        published: shouldPublish,
        publishedAt: shouldPublish ? now : null,
        authorId,
        tags: { connect: tagIds.map((id) => ({ id })) },
      },
      select: { id: true, slug: true },
    });
  });

  if (shouldPublish) {
    await enqueueJob(prisma, "notify-followers", { postId: created.id, authorId });
    await processJobsInline(prisma);
  }

  return getPostBySlug(prisma, created.slug, { viewerId: authorId, incrementView: false });
}

export async function updatePost(
  prisma: PrismaClient,
  slug: string,
  userId: string,
  input: UpdatePostPayload,
): Promise<PostDetail> {
  const existing = await prisma.post.findUnique({
    where: { slug },
    select: {
      id: true,
      authorId: true,
      title: true,
      content: true,
      excerpt: true,
      published: true,
      publishedAt: true,
    },
  });

  if (!existing) throw ApiError.notFound("That story doesn't exist or was removed.");
  if (existing.authorId !== userId) {
    throw ApiError.forbidden("Only the author can edit this story.");
  }

  const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
  const nextContent = input.content !== undefined ? input.content : existing.content;
  const nextPublished = input.published !== undefined ? input.published : existing.published;
  if (nextPublished) assertPublishable({ title: nextTitle, content: nextContent });

  let nextExcerpt = existing.excerpt;
  if (input.excerpt !== undefined) {
    nextExcerpt = input.excerpt.trim() ? input.excerpt.trim() : buildExcerpt(nextContent);
  } else if (input.content !== undefined) {
    const previousAuto = buildExcerpt(existing.content);
    if (!existing.excerpt || existing.excerpt === previousAuto) {
      nextExcerpt = buildExcerpt(nextContent);
    }
  }

  let nextPublishedAt = existing.publishedAt;
  if (!existing.published && nextPublished) nextPublishedAt = new Date();
  if (existing.published && !nextPublished) nextPublishedAt = null;

  await prisma.$transaction(async (tx) => {
    const data: Prisma.PostUpdateInput = {
      title: nextTitle,
      content: nextContent,
      excerpt: nextExcerpt,
      readingTime: calculateReadingTime(nextContent),
      published: nextPublished,
      publishedAt: nextPublishedAt,
    };
    if (input.coverImage !== undefined) {
      data.coverImage = input.coverImage.trim() ? input.coverImage.trim() : null;
    }
    if (input.tags !== undefined) {
      const tagIds = await resolveTagIds(tx, input.tags);
      data.tags = { set: tagIds.map((id) => ({ id })) };
    }
    await tx.post.update({ where: { id: existing.id }, data });
  });

  if (!existing.published && nextPublished) {
    await enqueueJob(prisma, "notify-followers", { postId: existing.id, authorId: userId });
    await processJobsInline(prisma);
  }

  return getPostBySlug(prisma, slug, { viewerId: userId, incrementView: false });
}

export async function deletePost(
  prisma: PrismaClient,
  slug: string,
  userId: string,
): Promise<void> {
  const existing = await prisma.post.findUnique({
    where: { slug },
    select: { id: true, authorId: true },
  });
  if (!existing) throw ApiError.notFound("That story doesn't exist or was removed.");
  if (existing.authorId !== userId) {
    throw ApiError.forbidden("Only the author can delete this story.");
  }
  await prisma.post.delete({ where: { id: existing.id } });
}

async function findPublishedPost(
  prisma: PrismaClient,
  slug: string,
): Promise<{ id: string; authorId: string }> {
  const post = await prisma.post.findUnique({
    where: { slug },
    select: { id: true, published: true, authorId: true },
  });
  if (!post || !post.published) {
    throw ApiError.notFound("That story doesn't exist or was removed.");
  }
  return { id: post.id, authorId: post.authorId };
}

export async function toggleLike(
  prisma: PrismaClient,
  slug: string,
  userId: string,
): Promise<{ liked: boolean; likeCount: number }> {
  const post = await findPublishedPost(prisma, slug);
  return prisma.$transaction(async (tx) => {
    const key = { userId_postId: { userId, postId: post.id } };
    const existing = await tx.like.findUnique({ where: key, select: { userId: true } });
    if (existing) {
      await tx.like.delete({ where: key });
    } else {
      await tx.like.create({ data: { userId, postId: post.id } });
      // The dedupeKey means an unlike → relike cycle doesn't re-notify.
      await createNotification(tx, {
        type: "LIKE",
        recipientId: post.authorId,
        actorId: userId,
        postId: post.id,
        dedupeKey: `like:${post.id}:${userId}`,
      });
    }
    const likeCount = await tx.like.count({ where: { postId: post.id } });
    return { liked: !existing, likeCount };
  });
}

export async function toggleBookmark(
  prisma: PrismaClient,
  slug: string,
  userId: string,
): Promise<{ bookmarked: boolean }> {
  const post = await findPublishedPost(prisma, slug);
  return prisma.$transaction(async (tx) => {
    const key = { userId_postId: { userId, postId: post.id } };
    const existing = await tx.bookmark.findUnique({ where: key, select: { userId: true } });
    if (existing) await tx.bookmark.delete({ where: key });
    else await tx.bookmark.create({ data: { userId, postId: post.id } });
    return { bookmarked: !existing };
  });
}
