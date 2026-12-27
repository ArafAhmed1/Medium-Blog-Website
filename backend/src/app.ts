import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
  type Router,
} from "express";
import helmet from "helmet";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import type { AppConfig } from "./config";
import { processJobs } from "./jobs/processor";
import { enqueueJob } from "./jobs/queue";
import { ApiError, validationError } from "./lib/errors";
import { incCounter, observeHistogram, renderMetrics } from "./lib/metrics";
import {
  IMAGE_CONTENT_TYPES,
  UPLOAD_FILENAME_REGEX,
  type ImageExtension,
} from "./lib/uploads";
import { rateLimit } from "./middleware/rateLimit";
import { createAuthRouter } from "./routes/auth";
import { createCommentRouter } from "./routes/comments";
import { createFeedRouter } from "./routes/feeds";
import { createNotificationRouter } from "./routes/notifications";
import { createPostRouter } from "./routes/posts";
import { createSearchRouter } from "./routes/search";
import { createTagRouter } from "./routes/tags";
import { createUploadRouter } from "./routes/uploads";
import { createUserRouter } from "./routes/users";
import type { AppDeps } from "./types";
import type { PrismaClient } from "@prisma/client";

export const APP_VERSION = "1.0.0";

export interface CreateAppOptions {
  prisma: PrismaClient;
  config: AppConfig;
  /** Optional sink for access logs (silenced in tests). */
  logger?: (line: string) => void;
}

/** Auth-scoped API paths whose responses must never be stored by a shared cache. */
function isPrivateApiPath(path: string): boolean {
  return (
    path.startsWith("/api/v1/auth") ||
    path.startsWith("/api/v1/notifications") ||
    path === "/api/v1/users/me" ||
    path.startsWith("/api/v1/users/me/")
  );
}

const PUBLIC_CACHEABLE_PREFIXES = ["/api/v1/posts", "/api/v1/search", "/api/v1/tags"];

function isPubliclyCacheable(path: string): boolean {
  if (PUBLIC_CACHEABLE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
    return true;
  }
  // Public author profiles and their story lists (`/users/me/*` is filtered out above).
  return path.startsWith("/api/v1/users/") && !isPrivateApiPath(path);
}

async function jobCounts(prisma: PrismaClient): Promise<Record<string, number>> {
  const rows = await prisma.job.groupBy({ by: ["status"], _count: { _all: true } });
  const counts: Record<string, number> = { pending: 0, running: 0, done: 0, failed: 0 };
  for (const row of rows) {
    counts[row.status.toLowerCase()] = row._count._all;
  }
  return counts;
}

/**
 * Builds the Prometheus `route` label for the request. Express reports the
 * matched path relative to the router it lives on, so routers are mounted with
 * a helper that records their public prefix in `res.locals.routeBase`.
 */
function routeLabel(req: Request, res: Response): string {
  const routePath: unknown = req.route?.path;
  if (typeof routePath !== "string") return "unmatched";
  const base = typeof res.locals.routeBase === "string" ? res.locals.routeBase : "";
  const joined = `${base}${routePath}` || "/";
  return joined.length > 1 && joined.endsWith("/") ? joined.slice(0, -1) : joined;
}

/** Mounts a router while remembering its public prefix for metrics labels. */
function mountRouter(app: Express, base: string, router: Router): void {
  const routeBase = base === "/" ? "" : base.replace(/\/$/, "");
  app.use(
    base,
    (_req, res, next) => {
      res.locals.routeBase = routeBase;
      next();
    },
    router,
  );
}

/**
 * Recognizes errors raised by `express.json` (body-parser) and maps them to the
 * same error envelope the API uses everywhere else.
 */
function bodyParserError(
  error: unknown,
): { status: number; code: string; message: string } | null {
  if (typeof error !== "object" || error === null) return null;
  const candidate = error as { type?: unknown; status?: unknown; statusCode?: unknown };
  const type = typeof candidate.type === "string" ? candidate.type : undefined;
  const status =
    typeof candidate.status === "number"
      ? candidate.status
      : typeof candidate.statusCode === "number"
        ? candidate.statusCode
        : undefined;

  if (type === "entity.too.large" || status === 413) {
    return {
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: "Request body must be 1 MB or smaller.",
    };
  }
  if (type === "entity.parse.failed") {
    return {
      status: 400,
      code: "INVALID_JSON",
      message: "Request body must be valid JSON.",
    };
  }
  if (type === "charset.unsupported" || type === "encoding.unsupported") {
    return {
      status: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: "Unsupported request encoding.",
    };
  }
  return null;
}

const SCALAR_VERSION = "1.89.0";

const DOCS_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <meta name="theme-color" content="#f6f2ea" />
    <meta
      name="description"
      content="Interactive reference for the Inkwell REST API: posts, comments, search, notifications, uploads, and the Postgres job queue."
    />
    <title>Inkwell API Reference</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      rel="stylesheet"
      href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap"
    />
    <style>
      :root {
        --scalar-font: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
        --scalar-font-code: "JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, monospace;
        --scalar-radius: 6px;
      }
      html,
      body {
        margin: 0;
        min-height: 100%;
        background: #f6f2ea;
        color: #161513;
        font-family: var(--scalar-font);
      }
      /* Match Scalar's light theme to Inkwell's paper & ink palette. */
      .light-mode {
        --scalar-color-1: #161513;
        --scalar-color-2: #4f4a42;
        --scalar-color-3: #7b7468;
        --scalar-color-accent: #c94a2b;
        --scalar-background-1: #fbf9f5;
        --scalar-background-2: #f6f2ea;
        --scalar-background-3: #ede6da;
        --scalar-background-accent: rgba(201, 74, 43, 0.09);
        --scalar-border-color: #ded6c8;
        --scalar-button-1: #161513;
        --scalar-button-1-hover: #2b2824;
        --scalar-button-1-color: #fbf9f5;
        --scalar-sidebar-background-1: #f6f2ea;
      }
      #app {
        min-height: 100vh;
      }
      .docs-loading {
        margin: 0;
        padding: 4rem 1.5rem;
        text-align: center;
        font-size: 0.9rem;
        color: #7b7468;
      }
    </style>
  </head>
  <body>
    <div id="app"><p class="docs-loading">Loading the Inkwell API reference…</p></div>
    <noscript>
      <p class="docs-loading">
        The interactive reference needs JavaScript. The raw OpenAPI document lives at
        <a href="/api/openapi.yaml">/api/openapi.yaml</a>.
      </p>
    </noscript>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@${SCALAR_VERSION}"></script>
    <script>
      Scalar.createApiReference("#app", {
        url: "/api/openapi.yaml",
        theme: "default",
        layout: "modern",
        darkMode: false,
        forceDarkModeState: "light",
        hideDarkModeToggle: true,
        showDeveloperTools: "never",
        agent: { disabled: true },
        persistAuth: false,
        defaultHttpClient: "shell/curl",
        metaData: {
          title: "Inkwell API Reference",
          description: "Interactive reference for the Inkwell REST API.",
        },
      });
    </script>
  </body>
</html>
`;

export function createApp({ prisma, config, logger }: CreateAppOptions): Express {
  const app = express();
  app.disable("x-powered-by");
  app.disable("etag");

  const deps: AppDeps = { prisma, config };

  // Security headers. The API reference page loads Scalar from a CDN and
  // bootstraps it with an inline script, so helmet's strict default CSP is
  // disabled; uploaded images are meant to be embedded cross-origin, and the
  // /uploads route sets its own `Cross-Origin-Resource-Policy: cross-origin`.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: false,
    }),
  );

  // Request id, structured access logs, and Prometheus metrics.
  app.use((req, res, next) => {
    const requestId = req.get("x-request-id") ?? randomUUID();
    res.setHeader("X-Request-Id", requestId);
    const startedAt = performance.now();
    const method = req.method;
    const path = req.path;

    res.on("finish", () => {
      const durationMs = performance.now() - startedAt;
      const status = res.statusCode;
      if (path !== "/metrics") {
        const route = routeLabel(req, res);
        incCounter("inkwell_http_requests_total", {
          method,
          route,
          status: String(status),
        });
        observeHistogram("inkwell_http_request_duration_seconds", durationMs / 1000, {
          method,
          route,
        });
      }
      if (logger && config.nodeEnv !== "test") {
        logger(`${method} ${path} ${status} ${Math.round(durationMs)}ms rid=${requestId}`);
      }
    });

    next();
  });

  app.use(cookieParser());

  // Credentialed CORS for the configured web origins. `cors` applies its headers
  // synchronously before `next()`, so the cache-policy middleware below runs
  // after it and owns the final `Vary` header.
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, false);
          return;
        }
        const normalized = origin.replace(/\/$/, "");
        callback(null, config.corsOrigins.includes(normalized) ? origin : false);
      },
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      exposedHeaders: [
        "X-Request-Id",
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-RateLimit-Reset",
        "Retry-After",
      ],
      credentials: true,
      maxAge: 86_400,
    }),
  );

  // Cache policy: personalized API responses are never shared; anonymous public
  // reads get a short shared-cache window with `Vary` so CDNs keep users apart.
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    const path = req.path;
    if (!path.startsWith("/api/")) {
      next();
      return;
    }

    // The API reference and spec routes own their `Cache-Control` (public, 5 min).
    if (path === "/api/openapi.yaml" || path === "/api/docs") {
      next();
      return;
    }

    res.setHeader("Vary", "Origin, Cookie, Authorization");
    if (isPrivateApiPath(path)) {
      res.setHeader("Cache-Control", "private, no-store");
      next();
      return;
    }
    if (isPubliclyCacheable(path)) {
      const hasCredentials = Boolean(req.get("cookie") || req.get("authorization"));
      res.setHeader(
        "Cache-Control",
        hasCredentials ? "private, no-store" : "public, max-age=15, stale-while-revalidate=60",
      );
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // JSON bodies are capped at 1 MB. Image uploads are multipart/form-data and
  // enforce their own 2 MB limit inside the uploads router.
  const jsonParser = express.json({ limit: "1mb" });
  app.use("/api", (req, res, next) => {
    if (req.path.startsWith("/v1/uploads/")) {
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  // Broad protection for the API surface + stricter limits on credential routes.
  app.use("/api/v1", rateLimit(config, { scope: "api", windowMs: 60_000, max: 300 }));
  app.use(
    "/api/v1/auth/signup",
    rateLimit(config, { scope: "signup", windowMs: 15 * 60_000, max: 10 }),
  );
  app.use(
    "/api/v1/auth/signin",
    rateLimit(config, { scope: "signin", windowMs: 15 * 60_000, max: 20 }),
  );

  app.get("/", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({
      name: "Inkwell API",
      version: APP_VERSION,
      documentation: "/api/docs",
      openapi: "/api/openapi.yaml",
      health: "/api/v1/health",
      metrics: "/metrics",
      feed: "/feed.xml",
      endpoints: {
        auth: "/api/v1/auth",
        posts: "/api/v1/posts",
        comments: "/api/v1/comments",
        users: "/api/v1/users",
        tags: "/api/v1/tags",
        search: "/api/v1/search",
        notifications: "/api/v1/notifications",
        uploads: "/api/v1/uploads",
      },
    });
  });

  /* ------------------------------ Health probes ----------------------------- */

  app.get("/health/live", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ status: "ok" });
  });

  app.get("/health/ready", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: "ready", database: "connected", timestamp: new Date().toISOString() });
    } catch {
      res
        .status(503)
        .json({ status: "not_ready", database: "unreachable", timestamp: new Date().toISOString() });
    }
  });

  app.get("/api/v1/health", async (_req, res) => {
    const timestamp = new Date().toISOString();
    try {
      const [, jobs] = await Promise.all([prisma.$queryRaw`SELECT 1`, jobCounts(prisma)]);
      res.json({
        status: "ok",
        database: "connected",
        timestamp,
        version: APP_VERSION,
        uptimeSeconds: Number(process.uptime().toFixed(1)),
        jobs,
      });
    } catch {
      res
        .status(503)
        .json({ status: "degraded", database: "unreachable", timestamp, version: APP_VERSION });
    }
  });

  /* --------------------------------- Metrics -------------------------------- */

  app.get("/metrics", async (_req, res) => {
    let jobs: Array<{ status: string; count: number }> | undefined;
    try {
      const rows = await prisma.job.groupBy({ by: ["status"], _count: { _all: true } });
      jobs = rows.map((row) => ({ status: row.status, count: row._count._all }));
    } catch {
      jobs = undefined;
    }
    res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(renderMetrics(jobs ? { jobs } : {}));
  });

  /* -------------------------------- API docs -------------------------------- */

  const openApiCandidates = [
    // Vercel bundles the function from the repository root.
    join(process.cwd(), "backend", "openapi.yaml"),
    // The Vercel function payload carries a copy next to its entrypoint.
    join(process.cwd(), "api", "openapi.yaml"),
    join(process.cwd(), "frontend", "api", "openapi.yaml"),
    // Running from backend/ (tsx, vitest) or a repository-root process.
    join(process.cwd(), "openapi.yaml"),
    join(process.cwd(), "..", "openapi.yaml"),
  ];

  const readOpenApiSpec = async (): Promise<string> => {
    let lastError: unknown;
    for (const candidate of openApiCandidates) {
      try {
        return await readFile(candidate, "utf8");
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("openapi.yaml was not found.");
  };

  let openapiCache: Promise<string> | null = null;
  const loadOpenApi = (): Promise<string> => {
    openapiCache ??= readOpenApiSpec();
    return openapiCache;
  };

  app.get("/api/openapi.yaml", async (_req, res, next) => {
    try {
      const spec = await loadOpenApi();
      res.setHeader("Content-Type", "application/yaml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=300");
      res.send(spec);
    } catch {
      openapiCache = null;
      next(ApiError.notFound("The API specification is not available in this deployment."));
    }
  });

  app.get("/api/docs", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=300");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(DOCS_HTML);
  });

  /* ----------------------------- Uploaded images ---------------------------- */

  app.get("/uploads/:filename", async (req, res, next) => {
    const filename = (req.params as Record<string, string | undefined>).filename ?? "";
    if (!UPLOAD_FILENAME_REGEX.test(filename)) {
      next(ApiError.notFound("That image doesn't exist."));
      return;
    }
    const upload = await prisma.upload.findUnique({
      where: { filename },
      select: { data: true },
    });
    if (!upload) {
      next(ApiError.notFound("That image doesn't exist."));
      return;
    }
    const ext = filename.slice(filename.lastIndexOf(".") + 1) as ImageExtension;
    res.setHeader("Content-Type", IMAGE_CONTENT_TYPES[ext] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.send(Buffer.from(upload.data));
  });

  /* ----------------------------- Scheduled jobs ----------------------------- */

  const isAuthorizedCronRequest = (req: Request): boolean => {
    const secret = config.cronSecret;
    if (!secret) return false;
    const match = /^Bearer\s+(.+)$/i.exec(req.get("authorization") ?? "");
    if (!match) return false;
    const provided = Buffer.from(match[1] ?? "");
    const expected = Buffer.from(secret);
    return provided.length === expected.length && timingSafeEqual(provided, expected);
  };

  app.get("/api/cron/jobs", async (req, res, next) => {
    if (!isAuthorizedCronRequest(req)) {
      next(ApiError.unauthorized("Cron requests need Authorization: Bearer <CRON_SECRET>."));
      return;
    }

    try {
      // Daily housekeeping plus any pending/retryable jobs. Inline publish
      // processing handles the happy path; this endpoint provides retries and
      // scheduled maintenance on serverless deployments without a worker.
      await enqueueJob(prisma, "prune-post-views", {});
      let claimed = 0;
      let succeeded = 0;
      let failed = 0;
      for (let round = 0; round < 5; round += 1) {
        const result = await processJobs(prisma, {
          workerId: `cron-${randomUUID().slice(0, 8)}`,
          batchSize: 25,
        });
        claimed += result.claimed;
        succeeded += result.succeeded;
        failed += result.failed;
        if (result.claimed === 0) break;
      }
      res.setHeader("Cache-Control", "no-store");
      res.json({ status: "ok", claimed, succeeded, failed });
    } catch (error) {
      next(error);
    }
  });

  /* --------------------------------- Routes --------------------------------- */

  mountRouter(app, "/", createFeedRouter(deps));
  mountRouter(app, "/api/v1/auth", createAuthRouter(deps));
  mountRouter(app, "/api/v1/posts", createPostRouter(deps));
  mountRouter(app, "/api/v1/comments", createCommentRouter(deps));
  mountRouter(app, "/api/v1/users", createUserRouter(deps));
  mountRouter(app, "/api/v1/tags", createTagRouter(deps));
  mountRouter(app, "/api/v1/search", createSearchRouter(deps));
  mountRouter(app, "/api/v1/notifications", createNotificationRouter(deps));
  mountRouter(app, "/api/v1/uploads", createUploadRouter(deps));

  app.use((_req, res) => {
    res
      .status(404)
      .json({ error: { code: "ROUTE_NOT_FOUND", message: "That API route does not exist." } });
  });

  app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    if (error instanceof ApiError) {
      res.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
      return;
    }

    if (error instanceof ZodError) {
      const apiError = validationError(error);
      res.status(apiError.status).json({
        error: { code: apiError.code, message: apiError.message, details: apiError.details },
      });
      return;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        res
          .status(404)
          .json({ error: { code: "NOT_FOUND", message: "That resource no longer exists." } });
        return;
      }
      if (error.code === "P2002") {
        res
          .status(409)
          .json({ error: { code: "CONFLICT", message: "That value is already in use." } });
        return;
      }
      if (error.code === "P2003") {
        res.status(422).json({
          error: { code: "INVALID_REFERENCE", message: "A related record does not exist." },
        });
        return;
      }
    }

    const parsedBodyError = bodyParserError(error);
    if (parsedBodyError) {
      res.status(parsedBodyError.status).json({
        error: { code: parsedBodyError.code, message: parsedBodyError.message },
      });
      return;
    }

    if (logger) logger(`UNHANDLED ${req.method} ${req.path}: ${String(error)}`);
    else if (config.nodeEnv !== "test") console.error(error);

    res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong on our side. Please try again." },
    });
  });

  return app;
}
