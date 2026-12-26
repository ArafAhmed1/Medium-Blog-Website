import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { AppConfig } from "../config";
import { processJobs } from "./processor";

export interface StartWorkerOptions {
  prisma: PrismaClient;
  config: Pick<AppConfig, "workerPollMs">;
  logger?: (line: string) => void;
  workerId?: string;
}

export interface WorkerHandle {
  workerId: string;
  stop: () => Promise<void>;
}

/** How long to wait before polling again when a batch found work. */
const BUSY_PAUSE_MS = 25;

/**
 * Long-running poll loop for background jobs. Designed to be started as its
 * own process (`npm run worker`); tests drive `processJobs` directly instead.
 */
export function startWorker({
  prisma,
  config,
  logger = (line) => console.log(line),
  workerId = `worker-${process.pid}-${randomUUID().slice(0, 8)}`,
}: StartWorkerOptions): WorkerHandle {
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  let inFlight: Promise<void> | null = null;

  const tick = async (): Promise<void> => {
    if (stopped) return;
    let delay = config.workerPollMs;
    try {
      const result = await processJobs(prisma, { workerId });
      if (result.claimed > 0) {
        delay = BUSY_PAUSE_MS;
        logger(
          `[worker] processed=${result.claimed} succeeded=${result.succeeded} failed=${result.failed}`,
        );
      }
    } catch (error) {
      logger(
        `[worker] poll failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (stopped) return;
    timer = setTimeout(() => {
      inFlight = tick();
    }, delay);
  };

  inFlight = tick();

  return {
    workerId,
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      await inFlight;
    },
  };
}
