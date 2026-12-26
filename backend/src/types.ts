import type { AppConfig } from "./config";
import type { PrismaClient } from "@prisma/client";

export type AuthSource = "bearer" | "cookie";

/** Resolved by `optionalAuth` when a valid, unrevoked session is present. */
export interface AuthContext {
  userId: string;
  sessionId: string;
  source: AuthSource;
}

/** Shared dependencies injected into routers and middleware. */
export interface AppDeps {
  prisma: PrismaClient;
  config: AppConfig;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
