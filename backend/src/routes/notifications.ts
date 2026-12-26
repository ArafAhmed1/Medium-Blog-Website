import { Router } from "express";
import { z } from "zod";
import { PAGE_SIZE_MAX, type UnreadCountResponse } from "@inkwell/common";
import { parseParam, parseQuery } from "../lib/validation";
import { createOptionalAuth, createRequireAuth } from "../middleware/auth";
import {
  countUnreadNotifications,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../services/notificationService";
import type { AppDeps } from "../types";

const notificationIdSchema = z.uuid("Invalid notification identifier.");

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(20),
  unread: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});

export function createNotificationRouter(deps: AppDeps): Router {
  const { prisma } = deps;
  const router = Router();

  router.use(createOptionalAuth(deps), createRequireAuth(deps));

  router.get("/", async (req, res) => {
    const query = parseQuery(req, listQuerySchema);
    const result = await listNotifications(prisma, req.auth!.userId, {
      page: query.page,
      limit: query.limit,
      unreadOnly: query.unread,
    });
    res.json(result);
  });

  router.get("/unread-count", async (req, res) => {
    const unreadCount = await countUnreadNotifications(prisma, req.auth!.userId);
    res.json({ unreadCount } satisfies UnreadCountResponse);
  });

  router.post("/read-all", async (req, res) => {
    const result = await markAllNotificationsRead(prisma, req.auth!.userId);
    res.json(result);
  });

  router.post("/:id/read", async (req, res) => {
    const id = parseParam(req, "id", notificationIdSchema);
    const unreadCount = await markNotificationRead(prisma, id, req.auth!.userId);
    res.json({ unreadCount } satisfies UnreadCountResponse);
  });

  return router;
}
