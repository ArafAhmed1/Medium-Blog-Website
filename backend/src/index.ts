import "dotenv/config";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { createJsonLogger } from "./lib/logger";
import { createPrismaClient } from "./lib/prisma";

const config = loadConfig();
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required. Copy backend/.env.example to backend/.env and configure it.");
}

const log = createJsonLogger("api");
const prisma = createPrismaClient(databaseUrl, config.nodeEnv === "development");
const app = createApp({
  prisma,
  config,
  logger: (line) => log(line),
});

const server = app.listen(config.port, () => {
  log(`Inkwell API listening on http://localhost:${config.port}`, "info", {
    environment: config.nodeEnv,
    corsOrigins: config.corsOrigins,
    docs: `${config.publicApiUrl}/api/docs`,
    appUrl: config.appUrl,
  });
  log("Background jobs run in a separate process: npm run worker", "info");
});

server.on("error", (error) => {
  log(`HTTP server failed to start: ${String(error)}`, "error");
  process.exit(1);
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${signal} received — closing server`, "info");
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
