import "dotenv/config";
import { loadConfig } from "./config";
import { createJsonLogger } from "./lib/logger";
import { createPrismaClient } from "./lib/prisma";
import { startWorker } from "./jobs/worker";

const config = loadConfig();
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    "DATABASE_URL is required. Copy backend/.env.example to backend/.env and configure it.",
  );
}

const log = createJsonLogger("worker");
const prisma = createPrismaClient(databaseUrl, false);
const worker = startWorker({
  prisma,
  config,
  logger: (line) => log(line),
});

log(`Inkwell worker started (poll=${config.workerPollMs}ms id=${worker.workerId})`);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${signal} received — finishing current job and exiting`);
  await worker.stop();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
