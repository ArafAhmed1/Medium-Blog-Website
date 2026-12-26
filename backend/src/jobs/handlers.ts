import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { ClaimedJob } from "./queue";

export type JobHandler = (prisma: PrismaClient, payload: unknown) => Promise<void>;

const notifyFollowersPayload = z.object({
  postId: z.string().min(1),
  authorId: z.string().min(1),
});

const VIEW_RETENTION_DAYS = 30;

/**
 * Job handlers are keyed by `Job.kind`. Each handler must be idempotent:
 * the queue retries failed jobs and may reclaim a job whose worker crashed
 * mid-flight. Notifications are protected by their unique `dedupeKey`.
 */
export const jobHandlers: Record<string, JobHandler> = {
  /**
   * Fan-out when a story is published: every follower of the author gets one
   * NEW_POST notification. Re-checks that the post is still published so an
   * unpublish that happens before the worker runs cancels the announcement.
   */
  "notify-followers": async (prisma, payload) => {
    const { postId, authorId } = notifyFollowersPayload.parse(payload);
    const post = await prisma.post.findFirst({
      where: { id: postId, authorId, published: true },
      select: { id: true },
    });
    if (!post) return;

    const followers = await prisma.follow.findMany({
      where: { followingId: authorId, followerId: { not: authorId } },
      select: { followerId: true },
    });
    if (followers.length === 0) return;

    await prisma.notification.createMany({
      data: followers.map(({ followerId }) => ({
        type: "NEW_POST" as const,
        recipientId: followerId,
        actorId: authorId,
        postId,
        dedupeKey: `new_post:${postId}:${followerId}`,
      })),
      skipDuplicates: true,
    });
  },

  /** Housekeeping: drop view-dedupe rows older than the retention window. */
  "prune-post-views": async (prisma) => {
    const cutoff = new Date(Date.now() - VIEW_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await prisma.postView.deleteMany({ where: { createdAt: { lt: cutoff } } });
  },
};

export async function runJob(prisma: PrismaClient, job: Pick<ClaimedJob, "kind" | "payload">): Promise<void> {
  const handler = jobHandlers[job.kind];
  if (!handler) {
    throw new Error(`Unknown job kind: ${job.kind}`);
  }
  await handler(prisma, job.payload);
}
