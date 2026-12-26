import type { Request, RequestHandler } from "express";
import type { AppConfig } from "../config";

interface RateLimitOptions {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Maximum requests allowed per key inside one window. */
  max: number;
  /** Namespace so auth and write limits don't share buckets. */
  scope: string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

function headerValue(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Small in-memory fixed-window limiter suitable for a single Node instance.
 * Swap for Redis/Upstash when scaling horizontally (see README roadmap).
 */
export function rateLimit(
  config: Pick<AppConfig, "rateLimitEnabled">,
  { windowMs, max, scope }: RateLimitOptions,
): RequestHandler {
  const buckets = new Map<string, Bucket>();
  let lastSweep = Date.now();

  return (req, res, next) => {
    if (!config.rateLimitEnabled) {
      next();
      return;
    }

    const now = Date.now();
    if (now - lastSweep > windowMs) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
      lastSweep = now;
    }

    const forwarded = headerValue(req, "x-forwarded-for")?.split(",")[0]?.trim();
    const ip = forwarded || headerValue(req, "x-real-ip") || "local";
    const key = `${scope}:${ip}`;
    const existing = buckets.get(key);
    const bucket: Bucket =
      existing && existing.resetAt > now
        ? existing
        : { count: 0, resetAt: now + windowMs };

    bucket.count += 1;
    buckets.set(key, bucket);

    const remaining = Math.max(0, max - bucket.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many requests. Take a breath and try again shortly.",
        },
      });
      return;
    }

    next();
  };
}
