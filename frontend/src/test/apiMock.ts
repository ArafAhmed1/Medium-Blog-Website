import { vi } from "vitest";
import { api } from "../lib/api";

export interface MockApiRequest {
  method: string;
  path: string;
  body?: unknown;
  signal?: AbortSignal;
}

export interface MockApiResponse {
  status?: number;
  body: unknown;
}

export type MockApiHandler = (request: MockApiRequest) => unknown | Promise<unknown>;

/** The `api` export mocked by `vi.mock("../lib/api", ...)` in component tests. */
export const apiMock = vi.mocked(api);

/**
 * Wires route handlers keyed by `"METHOD /path"`. Handlers may return a plain
 * body or `{ status, body }` (use `status >= 400` to make `api()` throw).
 */
export function resetApiMock(handlers: Record<string, MockApiHandler> = {}): void {
  apiMock.mockReset();
  apiMock.mockImplementation((async (
    path: string,
    options?: { method?: string; body?: unknown; signal?: AbortSignal },
  ) => {
    const request: MockApiRequest = {
      method: options?.method ?? "GET",
      path,
      body: options?.body,
      signal: options?.signal,
    };
    const handler = handlers[`${request.method} ${path}`];
    if (!handler) throw new Error(`Unexpected API call: ${request.method} ${path}`);
    const result = await handler(request);
    return result as never;
  }) as unknown as typeof api);
}

export function apiCalls(): MockApiRequest[] {
  return apiMock.mock.calls.map(([path, options]) => ({
    method: options?.method ?? "GET",
    path,
    body: options?.body,
    signal: options?.signal,
  }));
}
