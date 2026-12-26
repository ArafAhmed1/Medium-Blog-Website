import { Prisma, type PrismaClient } from "@prisma/client";
import { tableRef } from "../lib/prisma";

export const DEFAULT_JOB_MAX_ATTEMPTS = 5;
/** A RUNNING job untouched for this long is assumed to belong to a dead worker. */
export const STALE_JOB_MS = 5 * 60_000;

export interface EnqueueOptions {
  runAt?: Date;
  maxAttempts?: number;
}

export interface ClaimedJob {
  id: string;
  kind: string;
  payload: Prisma.JsonValue;
  attempts: number;
  maxAttempts: number;
}

export async function enqueueJob(
  prisma: PrismaClient,
  kind: string,
  payload: Record<string, unknown>,
  options: EnqueueOptions = {},
): Promise<string> {
  const job = await prisma.job.create({
    data: {
      kind,
      payload: payload as Prisma.InputJsonValue,
      maxAttempts: options.maxAttempts ?? DEFAULT_JOB_MAX_ATTEMPTS,
      ...(options.runAt ? { runAt: options.runAt } : {}),
    },
    select: { id: true },
  });
  return job.id;
}

/**
 * Atomically claims up to `limit` ready jobs for one worker. `FOR UPDATE SKIP
 * LOCKED` lets several workers poll the same table without handing the same
 * job to two of them. Stale RUNNING jobs (crashed workers) are reclaimed.
 */
export async function claimJobs(
  prisma: PrismaClient,
  workerId: string,
  limit = 5,
  staleAfterMs = STALE_JOB_MS,
): Promise<ClaimedJob[]> {
  const staleBefore = new Date(Date.now() - staleAfterMs);
  // Schema-qualify the table because raw SQL bypasses Prisma's `?schema=`.
  // String literals for the enum columns are coerced by Postgres without a
  // type cast, which would otherwise resolve against the wrong schema.
  const job = tableRef(prisma, "Job");
  return prisma.$queryRaw<ClaimedJob[]>`
    UPDATE ${job}
    SET
      "status" = 'RUNNING',
      "lockedAt" = now(),
      "lockedBy" = ${workerId},
      "attempts" = "attempts" + 1,
      "updatedAt" = now()
    WHERE "id" IN (
      SELECT "id" FROM ${job}
      WHERE ("status" = 'PENDING' AND "runAt" <= now())
         OR ("status" = 'RUNNING' AND "lockedAt" < ${staleBefore})
      ORDER BY "runAt" ASC, "createdAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "kind", "payload", "attempts", "maxAttempts"
  `;
}

export async function completeJob(prisma: PrismaClient, jobId: string): Promise<void> {
  await prisma.job.update({
    where: { id: jobId },
    data: {
      status: "DONE",
      completedAt: new Date(),
      lastError: null,
      lockedAt: null,
      lockedBy: null,
    },
  });
}

/** Exponential backoff (2s, 4s, 8s … capped at 5 minutes) between attempts. */
export function backoffMs(attempts: number): number {
  return Math.min(1000 * 2 ** Math.max(1, attempts), 5 * 60_000);
}

export async function failJob(
  prisma: PrismaClient,
  job: Pick<ClaimedJob, "id" | "attempts" | "maxAttempts">,
  error: unknown,
): Promise<{ willRetry: boolean }> {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
  const exhausted = job.attempts >= job.maxAttempts;
  await prisma.job.update({
    where: { id: job.id },
    data: exhausted
      ? { status: "FAILED", lastError: message, lockedAt: null, lockedBy: null }
      : {
          status: "PENDING",
          lastError: message,
          runAt: new Date(Date.now() + backoffMs(job.attempts)),
          lockedAt: null,
          lockedBy: null,
        },
  });
  return { willRetry: !exhausted };
}
