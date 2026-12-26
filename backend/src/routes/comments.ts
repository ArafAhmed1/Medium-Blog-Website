import { Router } from "express";
import { z } from "zod";
import { parseParam } from "../lib/validation";
import { createOptionalAuth, createRequireAuth } from "../middleware/auth";
import { deleteComment } from "../services/commentService";
import type { AppDeps } from "../types";

const commentIdSchema = z.uuid("Invalid comment identifier.");

export function createCommentRouter(deps: AppDeps): Router {
  const { prisma } = deps;
  const router = Router();
  const requireAuth = createRequireAuth(deps);

  router.use(createOptionalAuth(deps));

  router.delete("/:id", requireAuth, async (req, res) => {
    const id = parseParam(req, "id", commentIdSchema);
    await deleteComment(prisma, id, req.auth!.userId);
    res.status(204).end();
  });

  return router;
}
