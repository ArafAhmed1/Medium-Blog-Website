import type { IncomingMessage, ServerResponse } from "node:http";
import type { Express } from "express";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { createPrismaClient } from "./lib/prisma";

let cachedApp: Express | null = null;

/**
 * Serverless entrypoint used by Vercel (via the prebuilt bundle in
 * `backend/dist/vercel/vercel.cjs` and the root `api/index.js` function).
 * One Express app + Prisma client is reused across warm invocations. The app is
 * created lazily so importing the bundle never requires runtime env/DB access.
 */
export function getVercelApp(): Express {
  if (cachedApp) return cachedApp;

  const config = loadConfig();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required for the Vercel deployment.");
  }
  const prisma = createPrismaClient(databaseUrl, false);
  cachedApp = createApp({
    prisma,
    config,
    logger: (line) => console.log(line),
  });
  return cachedApp;
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  getVercelApp()(req, res);
}
