import { Router } from "express";
import { z } from "zod";
import {
  PAGE_SIZE_MAX,
  updateProfileInput,
  usernameSchema,
  type PostListResponse,
  type UserProfileResponse,
  type UserStatsResponse,
} from "@inkwell/common";
import { Prisma } from "@prisma/client";
import { ApiError } from "../lib/errors";
import {
  NIL_USER_ID,
  buildPostSummarySelect,
  publicAuthorSelect,
  sessionUserSelect,
  toPostSummary,
  toSessionUser,
  type PostSummaryRow,
  type PublicAuthorRow,
} from "../lib/serializers";
import { parseJson, parseParam, parseQuery } from "../lib/validation";
import { createOptionalAuth, createRequireAuth } from "../middleware/auth";
import { createNotification } from "../services/notificationService";
import { listPosts } from "../services/postService";
import type { AppDeps } from "../types";

const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(12),
});

const myPostsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(20),
  status: z.enum(["all", "draft", "published"]).default("all"),
});

type UserProfileRow = PublicAuthorRow & {
  createdAt: Date;
  _count: { posts: number; followers: number; following: number };
  followers: Array<{ followerId: string }>;
};

export function createUserRouter(deps: AppDeps): Router {
  const { prisma } = deps;
  const router = Router();
  const requireAuth = createRequireAuth(deps);

  router.use(createOptionalAuth(deps));

  router.patch("/me", requireAuth, async (req, res) => {
    const input = parseJson(req, updateProfileInput);
    const data: Prisma.UserUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.username !== undefined) data.username = input.username;
    if (input.bio !== undefined) data.bio = input.bio;
    if (input.avatarUrl !== undefined) data.avatarUrl = input.avatarUrl.trim() || null;

    try {
      const user = await prisma.user.update({
        where: { id: req.auth!.userId },
        data,
        select: sessionUserSelect,
      });
      res.json({ user: toSessionUser(user) });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw ApiError.conflict("USERNAME_TAKEN", "That username is already taken.");
      }
      throw error;
    }
  });

  router.get("/me/posts", requireAuth, async (req, res) => {
    const query = parseQuery(req, myPostsQuerySchema);
    const result = await listPosts(prisma, {
      viewerId: req.auth!.userId,
      authorId: req.auth!.userId,
      status: query.status,
      page: query.page,
      limit: query.limit,
    });
    res.json(result);
  });

  router.get("/me/bookmarks", requireAuth, async (req, res) => {
    const query = parseQuery(req, pageQuerySchema);
    const userId = req.auth!.userId;
    const where = { userId, post: { published: true } };

    // Ordered by when the reader saved the story (most recent first), not by
    // publish date, with pagination over the bookmark table itself.
    const [rows, total] = await Promise.all([
      prisma.bookmark.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        select: { post: { select: buildPostSummarySelect(userId) } },
      }),
      prisma.bookmark.count({ where }),
    ]);

    const data = rows.map((row) => toPostSummary(row.post as unknown as PostSummaryRow));
    const totalPages = Math.ceil(total / query.limit);
    const result: PostListResponse = {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasMore: query.page < totalPages,
      },
    };
    res.json(result);
  });

  router.get("/me/stats", requireAuth, async (req, res) => {
    const posts = await prisma.post.findMany({
      where: { authorId: req.auth!.userId },
      select: {
        published: true,
        views: true,
        _count: { select: { likes: true, comments: true } },
      },
    });

    const stats = posts.reduce(
      (acc, post) => {
        acc.totalPosts += 1;
        if (post.published) acc.publishedPosts += 1;
        else acc.drafts += 1;
        acc.totalViews += post.views;
        acc.totalLikes += post._count.likes;
        acc.totalComments += post._count.comments;
        return acc;
      },
      { totalPosts: 0, publishedPosts: 0, drafts: 0, totalViews: 0, totalLikes: 0, totalComments: 0 },
    );

    const response: UserStatsResponse = { stats };
    res.json(response);
  });

  router.get("/:username", async (req, res) => {
    const username = parseParam(req, "username", usernameSchema);
    const viewerId = req.auth?.userId;
    const user = (await prisma.user.findUnique({
      where: { username },
      select: {
        ...publicAuthorSelect,
        createdAt: true,
        _count: {
          select: {
            posts: { where: { published: true } },
            followers: true,
            following: true,
          },
        },
        followers: {
          where: { followerId: viewerId ?? NIL_USER_ID },
          select: { followerId: true },
          take: 1,
        },
      },
    })) as UserProfileRow | null;

    if (!user) throw ApiError.notFound("We couldn't find that writer.");

    const response: UserProfileResponse = {
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        bio: user.bio,
        avatarUrl: user.avatarUrl,
        createdAt: user.createdAt.toISOString(),
        stats: {
          posts: user._count.posts,
          followers: user._count.followers,
          following: user._count.following,
        },
        viewer: {
          isFollowing: user.followers.length > 0,
          isSelf: viewerId === user.id,
        },
      },
    };
    res.json(response);
  });

  router.get("/:username/posts", async (req, res) => {
    const username = parseParam(req, "username", usernameSchema);
    const query = parseQuery(req, pageQuerySchema);
    const exists = await prisma.user.findUnique({
      where: { username },
      select: { id: true },
    });
    if (!exists) throw ApiError.notFound("We couldn't find that writer.");

    const result = await listPosts(prisma, {
      viewerId: req.auth?.userId,
      authorUsername: username,
      page: query.page,
      limit: query.limit,
    });
    res.json(result);
  });

  router.post("/:username/follow", requireAuth, async (req, res) => {
    const username = parseParam(req, "username", usernameSchema);
    const userId = req.auth!.userId;
    const target = await prisma.user.findUnique({
      where: { username },
      select: { id: true },
    });
    if (!target) throw ApiError.notFound("We couldn't find that writer.");
    if (target.id === userId) {
      throw ApiError.unprocessable(
        "CANNOT_FOLLOW_SELF",
        "You can't follow yourself — your own stories are always here.",
      );
    }

    const key = { followerId_followingId: { followerId: userId, followingId: target.id } };
    const existing = await prisma.follow.findUnique({
      where: key,
      select: { followerId: true },
    });

    if (existing) {
      await prisma.follow.delete({ where: key });
    } else {
      await prisma.follow.create({ data: { followerId: userId, followingId: target.id } });
      await createNotification(prisma, {
        type: "FOLLOW",
        recipientId: target.id,
        actorId: userId,
        dedupeKey: `follow:${userId}:${target.id}`,
      });
    }

    const followerCount = await prisma.follow.count({ where: { followingId: target.id } });
    res.json({ following: !existing, followerCount });
  });

  return router;
}
