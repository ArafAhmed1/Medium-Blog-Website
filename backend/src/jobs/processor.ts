import type { PrismaClient } from "@prisma/client";
import { runJob } from "./handlers";
import { claimJobs, completeJob, failJob, type ClaimedJob } from "./queue";

export interface ProcessJobsOptions {
  workerId?: string;
  batchSize?: number;
}

export interface ProcessJobsResult {
  claimed: number;
  succeeded: number;
  failed: number;
}

/** Claims and runs one batch of ready jobs. Exported so tests can drive the queue. */
export async function processJobs(
  prisma: PrismaClient,
  options: ProcessJobsOptions = {},
): Promise<ProcessJobsResult> {
  const workerId = options.workerId ?? `worker-${process.pid}`;
  const jobs: ClaimedJob[] = await claimJobs(prisma, workerId, options.batchSize ?? 5);

  let succeeded = 0;
  let failed = 0;
  for (const job of jobs) {
    try {
      await runJob(prisma, job);
      await completeJob(prisma, job.id);
      succeeded += 1;
    } catch (error) {
      await failJob(prisma, job, error);
      failed += 1;
    }
  }

  return { claimed: jobs.length, succeeded, failed };
}
