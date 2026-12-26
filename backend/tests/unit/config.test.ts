import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config";

const STRONG_SECRET = "s".repeat(48);

describe("loadConfig", () => {
  it("uses safe development defaults", () => {
    const config = loadConfig({});
    expect(config.nodeEnv).toBe("development");
    expect(config.port).toBe(8787);
    expect(config.jwtSecret.length).toBeGreaterThanOrEqual(32);
    expect(config.corsOrigins).toEqual(["http://localhost:5173"]);
    expect(config.cookieSameSite).toBe("Lax");
    expect(config.cookieSecure).toBe(false);
    expect(config.rateLimitEnabled).toBe(true);
    expect(config.cronSecret).toBeNull();
  });

  it("requires an explicit JWT secret in production", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: "production", JWT_SECRET: "   " })).toThrow(/JWT_SECRET/);
  });

  it("rejects secrets shorter than 32 characters", () => {
    expect(() =>
      loadConfig({ NODE_ENV: "production", JWT_SECRET: "too-short" }),
    ).toThrow(/32 characters/);
    expect(() =>
      loadConfig({ NODE_ENV: "production", JWT_SECRET: "s".repeat(31) }),
    ).toThrow(/32 characters/);
    expect(() =>
      loadConfig({ NODE_ENV: "production", JWT_SECRET: "s".repeat(32) }),
    ).not.toThrow();
  });

  it("defaults to secure cookies in production and accepts explicit overrides", () => {
    const config = loadConfig({ NODE_ENV: "production", JWT_SECRET: STRONG_SECRET });
    expect(config.cookieSecure).toBe(true);
    expect(config.cookieSameSite).toBe("Lax");

    const local = loadConfig({
      NODE_ENV: "production",
      JWT_SECRET: STRONG_SECRET,
      COOKIE_SECURE: "false",
    });
    expect(local.cookieSecure).toBe(false);
  });

  it("supports cross-site cookies only when they are secure", () => {
    expect(() =>
      loadConfig({ COOKIE_SAMESITE: "none", COOKIE_SECURE: "false" }),
    ).toThrow(/COOKIE_SECURE/);

    const config = loadConfig({
      NODE_ENV: "production",
      JWT_SECRET: STRONG_SECRET,
      COOKIE_SAMESITE: "none",
    });
    expect(config.cookieSecure).toBe(true);
    expect(config.cookieSameSite).toBe("None");
  });

  it("normalizes SameSite casing and falls back to Lax for unknown values", () => {
    expect(loadConfig({ COOKIE_SAMESITE: "STRICT" }).cookieSameSite).toBe("Strict");
    expect(loadConfig({ COOKIE_SAMESITE: "weird" }).cookieSameSite).toBe("Lax");
  });

  it("splits, trims, and normalizes the CORS origin list", () => {
    const config = loadConfig({
      CORS_ORIGIN: " https://inkwell.example.com/ , https://www.inkwell.example.com ,, ",
    });
    expect(config.corsOrigins).toEqual([
      "https://inkwell.example.com",
      "https://www.inkwell.example.com",
    ]);
  });

  it("validates the port", () => {
    expect(loadConfig({ PORT: "9000" }).port).toBe(9000);
    expect(() => loadConfig({ PORT: "0" })).toThrow(/PORT/);
    expect(() => loadConfig({ PORT: "-1" })).toThrow(/PORT/);
    expect(() => loadConfig({ PORT: "not-a-number" })).toThrow(/PORT/);
    expect(() => loadConfig({ PORT: "3000.5" })).toThrow(/PORT/);
  });

  it("normalizes NODE_ENV and honours the rate limit switch", () => {
    expect(loadConfig({ NODE_ENV: "test" }).nodeEnv).toBe("test");
    expect(loadConfig({ NODE_ENV: "staging" }).nodeEnv).toBe("development");
    expect(loadConfig({ RATE_LIMIT_ENABLED: "false" }).rateLimitEnabled).toBe(false);
    expect(loadConfig({ RATE_LIMIT_ENABLED: "true" }).rateLimitEnabled).toBe(true);
  });

  it("derives public URLs and worker poll intervals with safe defaults", () => {
    const defaults = loadConfig({});
    expect(defaults.appUrl).toBe("http://localhost:5173");
    expect(defaults.publicApiUrl).toBe("http://localhost:8787");
    expect(defaults.cronSecret).toBeNull();
    expect(defaults.workerPollMs).toBe(2000);

    const custom = loadConfig({
      PORT: "9000",
      APP_URL: "https://inkwell.example.com/",
      PUBLIC_API_URL: "https://api.inkwell.example.com/",
      CRON_SECRET: "c".repeat(24),
      WORKER_POLL_MS: "500",
    });
    expect(custom.appUrl).toBe("https://inkwell.example.com");
    expect(custom.publicApiUrl).toBe("https://api.inkwell.example.com");
    expect(custom.cronSecret).toBe("c".repeat(24));
    expect(custom.workerPollMs).toBe(500);

    // PUBLIC_API_URL defaults to the API origin on a custom port.
    expect(loadConfig({ PORT: "9000" }).publicApiUrl).toBe("http://localhost:9000");
  });

  it("validates the optional cron secret", () => {
    expect(loadConfig({ CRON_SECRET: "   " }).cronSecret).toBeNull();
    expect(loadConfig({ CRON_SECRET: "16-char-secret!!" }).cronSecret).toBe("16-char-secret!!");
    expect(() => loadConfig({ CRON_SECRET: "too-short" })).toThrow(/CRON_SECRET/);
    expect(() => loadConfig({ CRON_SECRET: "s".repeat(15) })).toThrow(/CRON_SECRET/);
  });

  it("rejects invalid public URLs and worker poll intervals", () => {
    expect(() => loadConfig({ APP_URL: "not-a-url" })).toThrow(/APP_URL/);
    expect(() => loadConfig({ APP_URL: "ftp://example.com" })).toThrow(/APP_URL/);
    expect(() => loadConfig({ PUBLIC_API_URL: "javascript:alert(1)" })).toThrow(/PUBLIC_API_URL/);
    expect(() => loadConfig({ WORKER_POLL_MS: "10" })).toThrow(/WORKER_POLL_MS/);
    expect(() => loadConfig({ WORKER_POLL_MS: "60001" })).toThrow(/WORKER_POLL_MS/);
    expect(() => loadConfig({ WORKER_POLL_MS: "1.5" })).toThrow(/WORKER_POLL_MS/);
  });
});
