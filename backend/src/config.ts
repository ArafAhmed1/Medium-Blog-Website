export interface AppConfig {
  nodeEnv: "development" | "production" | "test";
  port: number;
  jwtSecret: string;
  corsOrigins: string[];
  cookieSecure: boolean;
  cookieSameSite: "Lax" | "Strict" | "None";
  rateLimitEnabled: boolean;
  /** bcrypt work factor; 12 in production, lowered in tests for speed. */
  bcryptRounds: number;
  /** Public URL of the web client, used for RSS, sitemap and canonical links. */
  appUrl: string;
  /** Public URL of this API, used to build absolute upload URLs. */
  publicApiUrl: string;
  /** Shared secret for the scheduled job endpoint (Vercel Cron); null disables it. */
  cronSecret: string | null;
  /** How often the background worker polls the job table when idle. */
  workerPollMs: number;
}

const DEV_SECRET = "inkwell-local-development-secret-do-not-use-in-production";

function parseSameSite(value: string | undefined): "Lax" | "Strict" | "None" {
  const normalized = (value ?? "Lax").toLowerCase();
  if (normalized === "none" || normalized === "strict") {
    return normalized === "none" ? "None" : "Strict";
  }
  return "Lax";
}

function parsePublicUrl(raw: string | undefined, fallback: string, name: string): string {
  const value = (raw?.trim() || fallback).replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute http(s) URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${name} must be an absolute http(s) URL.`);
  }
  return value;
}

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  name: string,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

/**
 * Reads and validates runtime configuration. Fail fast on unsafe production
 * defaults rather than silently issuing forgeable sessions.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv =
    env.NODE_ENV === "production" || env.NODE_ENV === "test"
      ? env.NODE_ENV
      : "development";

  const jwtSecret = env.JWT_SECRET?.trim() || (nodeEnv === "production" ? "" : DEV_SECRET);
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error("JWT_SECRET must be set to a random value of at least 32 characters.");
  }

  const cookieSameSite = parseSameSite(env.COOKIE_SAMESITE);
  const cookieSecure = env.COOKIE_SECURE
    ? env.COOKIE_SECURE === "true"
    : nodeEnv === "production";

  if (cookieSameSite === "None" && !cookieSecure) {
    throw new Error("COOKIE_SAMESITE=None requires COOKIE_SECURE=true.");
  }

  const corsOrigins = (env.CORS_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);

  const port = parsePositiveInt(env.PORT, 8787, "PORT", 1, 65_535);

  const rawRounds = env.BCRYPT_ROUNDS === undefined ? NaN : Number(env.BCRYPT_ROUNDS);
  const bcryptRounds = env.BCRYPT_ROUNDS === undefined || env.BCRYPT_ROUNDS === "" ? 12 : rawRounds;
  if (!Number.isInteger(bcryptRounds) || bcryptRounds < 4 || bcryptRounds > 15) {
    throw new Error("BCRYPT_ROUNDS must be an integer between 4 and 15.");
  }
  if (nodeEnv === "production" && bcryptRounds < 12) {
    throw new Error("BCRYPT_ROUNDS must be at least 12 in production.");
  }

  const cronSecret = (env.CRON_SECRET ?? "").trim();
  if (cronSecret && cronSecret.length < 16) {
    throw new Error("CRON_SECRET must be at least 16 characters when configured.");
  }

  return {
    nodeEnv,
    port,
    jwtSecret,
    corsOrigins,
    cookieSecure,
    cookieSameSite,
    rateLimitEnabled: env.RATE_LIMIT_ENABLED !== "false",
    bcryptRounds,
    appUrl: parsePublicUrl(env.APP_URL, "http://localhost:5173", "APP_URL"),
    publicApiUrl: parsePublicUrl(
      env.PUBLIC_API_URL,
      `http://localhost:${port}`,
      "PUBLIC_API_URL",
    ),
    cronSecret: cronSecret || null,
    workerPollMs: parsePositiveInt(env.WORKER_POLL_MS, 2000, "WORKER_POLL_MS", 50, 60_000),
  };
}
