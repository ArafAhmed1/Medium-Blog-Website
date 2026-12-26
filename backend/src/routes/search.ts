import { Router } from "express";
import { z } from "zod";
import { parseQuery } from "../lib/validation";
import { createOptionalAuth } from "../middleware/auth";
import { searchContent } from "../services/searchService";
import type { AppDeps } from "../types";

const searchQuerySchema = z.object({
  q: z.string().trim().min(1, "Enter something to search for.").max(100),
  type: z.enum(["all", "posts", "people", "tags"]).default("all"),
  limit: z.coerce.number().int().min(1).max(20).default(6),
});

export function createSearchRouter(deps: AppDeps): Router {
  const { prisma } = deps;
  const router = Router();

  router.use(createOptionalAuth(deps));

  router.get("/", async (req, res) => {
    const query = parseQuery(req, searchQuerySchema);
    const result = await searchContent(prisma, {
      query: query.q,
      type: query.type,
      limit: query.limit,
      ...(req.auth?.userId ? { viewerId: req.auth.userId } : {}),
    });
    res.json(result);
  });

  return router;
}
