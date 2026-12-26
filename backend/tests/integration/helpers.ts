import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";
import type { PostDetail, SessionUser, SignupInput } from "@inkwell/common";
import { createApp } from "../../src/app";
import { loadConfig, type AppConfig } from "../../src/config";
import { createPrismaClient, tableRef } from "../../src/lib/prisma";

/**
 * Loads KEY=VALUE pairs from .env.test without overriding variables that the
 * environment (CI, shell) already provides.
 */
function loadEnvFile(filePath: string): void {
  let contents: string;
  try {
    contents = readFileSync(filePath, "utf8");
  } catch {
    return;
  }
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line
      .slice(separator + 1)
      .trim()
      .replace(/^['"]|['"]$/g, "");
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

const here = dirname(fileURLToPath(import.meta.url));
loadEnvFile(resolve(here, "../../.env.test"));

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    "Integration tests need TEST_DATABASE_URL. Copy backend/.env.test.example to backend/.env.test or set it in the environment.",
  );
}

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error("Integration tests need a JWT_SECRET of at least 32 characters (backend/.env.test).");
}

export const testConfig: AppConfig = {
  ...loadConfig({
    ...process.env,
    NODE_ENV: "test",
    JWT_SECRET: jwtSecret,
    CORS_ORIGIN: "http://localhost:5173",
    COOKIE_SAMESITE: "Lax",
    COOKIE_SECURE: "false",
    RATE_LIMIT_ENABLED: "false",
    BCRYPT_ROUNDS: "4",
  }),
  rateLimitEnabled: false,
  // Keep uploads out of the repository and isolated between test runs.
  uploadDir: join(tmpdir(), "inkwell-test-uploads"),
};

export const prisma: PrismaClient = createPrismaClient(databaseUrl, false);
export const app = createApp({ prisma, config: testConfig });

let server: Server | null = null;
let serverUrl: string | null = null;

async function ensureServer(): Promise<string> {
  if (serverUrl) return serverUrl;
  const instance = createServer(app);
  await new Promise<void>((resolve, reject) => {
    instance.once("error", reject);
    instance.listen(0, "127.0.0.1", () => resolve());
  });
  instance.unref();
  server = instance;
  const address = instance.address() as AddressInfo;
  serverUrl = `http://127.0.0.1:${address.port}`;
  return serverUrl;
}

/** Sends a real HTTP request to the Express app on an ephemeral local port. */
export async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const baseUrl = await ensureServer();
  return fetch(`${baseUrl}${path}`, init);
}

/** Stops the ephemeral test server so keep-alive sockets don't hold the worker open. */
export async function closeTestServer(): Promise<void> {
  const instance = server;
  server = null;
  serverUrl = null;
  if (!instance) return;
  await new Promise<void>((resolve) => {
    instance.close(() => resolve());
    instance.closeAllConnections();
  });
}

const APPLICATION_TABLES = [
  "User",
  "Post",
  "Tag",
  "Like",
  "Bookmark",
  "Comment",
  "Follow",
  "_PostToTag",
  "Session",
  "Notification",
  "PostView",
  "Job",
] as const;

/**
 * Empties every application table while keeping the schema and migrations
 * intact. TRUNCATE is raw SQL, so table names are qualified with the test
 * schema (Prisma's `?schema=` only rewrites ORM queries).
 */
export async function resetDatabase(): Promise<void> {
  const tables = APPLICATION_TABLES.map((table) => tableRef(prisma, table));
  await prisma.$executeRaw`TRUNCATE TABLE ${Prisma.join(tables, ", ")} RESTART IDENTITY CASCADE`;
}

export interface ApiResult<T> {
  status: number;
  body: T;
  headers: Headers;
  text: string;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  rawBody?: string;
  cookie?: string;
  bearer?: string;
  origin?: string;
  headers?: Record<string, string>;
}

/** Small typed wrapper around `request` that parses JSON bodies. */
export async function api<T = unknown>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined || options.rawBody !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.bearer) headers.Authorization = `Bearer ${options.bearer}`;
  if (options.origin) headers.Origin = options.origin;

  const init: RequestInit = { method: options.method ?? "GET", headers };
  if (options.rawBody !== undefined) init.body = options.rawBody;
  else if (options.body !== undefined) init.body = JSON.stringify(options.body);

  const response = await request(path, init);
  const text = await response.text();
  let body: unknown;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body: body as T, headers: response.headers, text };
}

export interface TestUser {
  cookie: string;
  token: string;
  user: SessionUser;
  password: string;
}

/** Creates a unique writer account and returns its session cookie + bearer token. */
export async function signUp(overrides: Partial<SignupInput> = {}): Promise<TestUser> {
  const suffix = randomBytes(4).toString("hex");
  const password = overrides.password ?? "password123";
  const input: SignupInput = {
    name: "Test Writer",
    username: `writer_${suffix}`,
    email: `writer_${suffix}@example.com`,
    password,
    ...overrides,
  };

  const response = await request("/api/v1/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (response.status !== 201) {
    throw new Error(`signUp failed (${response.status}): ${await response.text()}`);
  }

  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) throw new Error("signUp did not return a Set-Cookie header");
  const payload = (await response.json()) as { user: SessionUser };
  const cookie = setCookie.split(";")[0]!;
  const token = cookie.slice(cookie.indexOf("=") + 1);

  return { cookie, token, user: payload.user, password };
}

export interface CreatePostOptions {
  title?: string;
  content?: string;
  excerpt?: string;
  coverImage?: string;
  tags?: string[];
  published?: boolean;
}

const DEFAULT_CONTENT =
  "This is a thoughtful story with more than twenty characters of content for readers to enjoy.";

/** Creates a story through the API as the given writer. */
export async function createPostAs(
  user: TestUser,
  options: CreatePostOptions = {},
): Promise<PostDetail> {
  const response = await api<{ post: PostDetail }>("/api/v1/posts", {
    method: "POST",
    cookie: user.cookie,
    body: {
      title: options.title ?? "A Story Worth Reading",
      content: options.content ?? DEFAULT_CONTENT,
      excerpt: options.excerpt ?? "",
      coverImage: options.coverImage ?? "",
      tags: options.tags ?? [],
      published: options.published ?? true,
    },
  });
  if (response.status !== 201) {
    throw new Error(`createPostAs failed (${response.status}): ${response.text}`);
  }
  return response.body.post;
}
