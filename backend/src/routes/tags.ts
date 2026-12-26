import { Router } from "express";
import { z } from "zod";
import type { TrendingTag } from "@inkwell/common";
import { parseQuery } from "../lib/validation";
import type { AppDeps } from "../types";

const trendingQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(30).default(10),
});

export function createTagRouter(deps: AppDeps): Router {
  const { prisma } = deps;
  const router = Router();

  router.get("/trending", async (req, res) => {
    const { limit } = parseQuery(req, trendingQuerySchema);
    const tags = await prisma.tag.findMany({
      select: {
        name: true,
        slug: true,
        _count: { select: { posts: { where: { published: true } } } },
      },
      take: 60,
    });

    const data: TrendingTag[] = tags
      .map((tag) => ({ name: tag.name, slug: tag.slug, count: tag._count.posts }))
      .filter((tag) => tag.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, limit);

    res.json({ data });
  });

  return router;
}
