import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config";
import { rateLimit } from "../../src/middleware/rateLimit";

function buildApp({ enabled, max }: { enabled: boolean; max: number }) {
  const app = express();
  const config = { ...loadConfig({ NODE_ENV: "test" }), rateLimitEnabled: enabled };
  app.use("/limited", rateLimit(config, { scope: "unit", windowMs: 60_000, max }));
  app.get("/limited", (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

/** Boots the Express app on an ephemeral port, runs the test, then shuts it down. */
async function withApp<T>(
  options: { enabled: boolean; max: number },
  run: (url: string) => Promise<T>,
): Promise<T> {
  const server = createServer(buildApp(options));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
}

describe("rateLimit middleware", () => {
  it("allows requests up to the limit, exposes headers, then returns 429", async () => {
    await withApp({ enabled: true, max: 2 }, async (url) => {
      const headers = { "x-forwarded-for": "203.0.113.7" };

      const first = await fetch(`${url}/limited`, { headers });
      expect(first.status).toBe(200);
      expect(first.headers.get("x-ratelimit-limit")).toBe("2");
      expect(first.headers.get("x-ratelimit-remaining")).toBe("1");

      const second = await fetch(`${url}/limited`, { headers });
      expect(second.status).toBe(200);
      expect(second.headers.get("x-ratelimit-remaining")).toBe("0");

      const third = await fetch(`${url}/limited`, { headers });
      expect(third.status).toBe(429);
      expect(third.headers.get("retry-after")).toMatch(/^\d+$/);
      expect(third.headers.get("x-ratelimit-remaining")).toBe("0");
      const body = (await third.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("RATE_LIMITED");
      expect(body.error.message).toMatch(/Too many requests/);
    });
  });

  it("keeps separate buckets per client address", async () => {
    await withApp({ enabled: true, max: 1 }, async (url) => {
      const first = await fetch(`${url}/limited`, {
        headers: { "x-forwarded-for": "198.51.100.1" },
      });
      const second = await fetch(`${url}/limited`, {
        headers: { "x-forwarded-for": "198.51.100.2, 10.0.0.1" },
      });
      const third = await fetch(`${url}/limited`, {
        headers: { "x-forwarded-for": "198.51.100.1" },
      });

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(third.status).toBe(429);
    });
  });

  it("uses the right-most proxy text for x-real-ip when x-forwarded-for is absent", async () => {
    await withApp({ enabled: true, max: 1 }, async (url) => {
      const first = await fetch(`${url}/limited`, { headers: { "x-real-ip": "192.0.2.10" } });
      const second = await fetch(`${url}/limited`, { headers: { "x-real-ip": "192.0.2.10" } });
      const other = await fetch(`${url}/limited`, { headers: { "x-real-ip": "192.0.2.11" } });
      expect(first.status).toBe(200);
      expect(second.status).toBe(429);
      expect(other.status).toBe(200);
    });
  });

  it("passes every request through untouched when disabled", async () => {
    await withApp({ enabled: false, max: 1 }, async (url) => {
      for (let index = 0; index < 4; index += 1) {
        const response = await fetch(`${url}/limited`, {
          headers: { "x-forwarded-for": "203.0.113.9" },
        });
        expect(response.status).toBe(200);
        expect(response.headers.get("x-ratelimit-limit")).toBeNull();
      }
    });
  });
});
