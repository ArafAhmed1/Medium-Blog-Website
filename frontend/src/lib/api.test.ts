import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, resolveApiBase } from "./api";

function mockFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("resolveApiBase", () => {
  it("defaults to the same-origin API path", () => {
    expect(resolveApiBase(undefined)).toBe("/api/v1");
    expect(resolveApiBase("  ")).toBe("/api/v1");
  });

  it("ignores the legacy example placeholder host", () => {
    expect(resolveApiBase("https://your-api-host.example.com/api/v1")).toBe("/api/v1");
  });

  it("keeps an explicitly configured API base", () => {
    expect(resolveApiBase("https://api.inkwell.test/api/v1/")).toBe(
      "https://api.inkwell.test/api/v1",
    );
  });
});

describe("api", () => {
  it("returns parsed JSON for successful responses", async () => {
    mockFetch(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(api<{ ok: boolean }>("/health")).resolves.toEqual({ ok: true });
  });

  it("returns undefined for 204 responses", async () => {
    mockFetch(new Response(null, { status: 204 }));
    await expect(api("/logout", { method: "POST" })).resolves.toBeUndefined();
  });

  it("throws a structured ApiError when the server sends an error envelope", async () => {
    mockFetch(
      new Response(
        JSON.stringify({
          error: {
            code: "VALIDATION_ERROR",
            message: "Title is required.",
            details: [{ path: "title", message: "Required" }],
          },
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(api("/posts", { method: "POST", body: {} })).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
      code: "VALIDATION_ERROR",
      message: "Title is required.",
      details: [{ path: "title", message: "Required" }],
    });
  });

  it("rejects non-JSON error responses without exposing the raw body", async () => {
    mockFetch(
      new Response("<html>Bad gateway</html>", {
        status: 502,
        headers: { "Content-Type": "text/html" },
      }),
    );

    await expect(api("/posts")).rejects.toMatchObject({
      name: "ApiError",
      status: 502,
      code: "REQUEST_FAILED",
      message: "Something went wrong. Please try again.",
      details: [],
    });
  });

  it("rejects non-JSON 2xx responses instead of returning null", async () => {
    mockFetch(
      new Response("<!doctype html><html><body>SPA fallback</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    );

    const error = await api("/posts").catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 200,
      code: "INVALID_RESPONSE",
      message: "The server returned an unexpected response. Please try again.",
    });
  });
});
