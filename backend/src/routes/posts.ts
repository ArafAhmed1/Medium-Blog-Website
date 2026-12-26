import { createHash } from "node:crypto";
import { Router, type Request } from "express";
import { z } from "zod";
import {
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  commentInput,
  createPostInput,
  postTabSchema,
  updatePostInput,
} from "@inkwell/common";
import { parseJson, parseParam, parseQuery } from "../lib/validation";
import { createOptionalAuth, createRequireAuth } from "../middleware/auth";
import { rateLimit } from "../middleware/rateLimit";
import {
  createPost,
  deletePost,
  getPostBySlug,
  listPosts,
  toggleBookmark,
  toggleLike,
  updatePost,
} from "../services/postService";
import { addComment, listComments } from "../services/commentService";
import type { AppDeps } from "../types";

const listQuerySchema = z.object({
  tab: postTabSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(PAGE_SIZE_DEFAULT),
  q: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(40).optional(),
  author: z.string().trim().max(30).optional(),
});

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9-]+$/, "Invalid story identifier.");

/**
 * Stable key for view deduplication: authenticated readers are keyed by user
 * id; anonymous readers by a salted-free hash of IP + user agent (never stored
 * in raw form). Repeated reads within 12 hours don't inflate view counts.
 */
function viewerKey(req: Request): string {
  if (req.auth?.userId) return `user:${req.auth.userId}`;
  const forwarded = req.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || req.get("x-real-ip") || "local";
  const ua = req.get("user-agent") ?? "";
  const digest = createHash("sha256").update(`${ip}|${ua}`).digest("hex").slice(0, 32);
  return `anon:${digest}`;
}

export function createPostRouter(deps: AppDeps): Router {
  const { prisma, config } = deps;
  const router = Router();
  const requireAuth = createRequireAuth(deps);

  router.use(createOptionalAuth(deps));

  router.get("/", async (req, res) => {
    const query = parseQuery(req, listQuerySchema);
    const result = await listPosts(prisma, {
      viewerId: req.auth?.userId,
      page: query.page,
      limit: query.limit,
      ...(query.tab ? { tab: query.tab } : {}),
      ...(query.q ? { q: query.q } : {}),
      ...(query.tag ? { tag: query.tag } : {}),
      ...(query.author ? { authorUsername: query.author } : {}),
    });
    res.json(result);
  });

  router.post(
    "/",
    requireAuth,
    rateLimit(config, { scope: "post-write", windowMs: 60_000, max: 20 }),
    async (req, res) => {
      const input = parseJson(req, createPostInput);
      const post = await createPost(prisma, req.auth!.userId, input);
      res.status(201).json({ post });
    },
  );

  router.get("/:slug", async (req, res) => {
    const slug = parseParam(req, "slug", slugSchema);
    const post = await getPostBySlug(prisma, slug, {
      viewerId: req.auth?.userId,
      viewerKey: viewerKey(req),
    });
    res.json({ post });
  });

  router.put("/:slug", requireAuth, async (req, res) => {
    const slug = parseParam(req, "slug", slugSchema);
    const input = parseJson(req, updatePostInput);
    const post = await updatePost(prisma, slug, req.auth!.userId, input);
    res.json({ post });
  });

  router.delete("/:slug", requireAuth, async (req, res) => {
    const slug = parseParam(req, "slug", slugSchema);
    await deletePost(prisma, slug, req.auth!.userId);
    res.status(204).end();
  });

  router.post("/:slug/like", requireAuth, async (req, res) => {
    const slug = parseParam(req, "slug", slugSchema);
    const result = await toggleLike(prisma, slug, req.auth!.userId);
    res.json(result);
  });

  router.post("/:slug/bookmark", requireAuth, async (req, res) => {
    const slug = parseParam(req, "slug", slugSchema);
    const result = await toggleBookmark(prisma, slug, req.auth!.userId);
    res.json(result);
  });

  router.get("/:slug/comments", async (req, res) => {
    const slug = parseParam(req, "slug", slugSchema);
    const result = await listComments(prisma, slug, req.auth?.userId);
    res.json(result);
  });

  router.post("/:slug/comments", requireAuth, async (req, res) => {
    const slug = parseParam(req, "slug", slugSchema);
    const input = parseJson(req, commentInput);
    const comment = await addComment(prisma, slug, req.auth!.userId, input);
    res.status(201).json({ comment });
  });

  return router;
}
