import type { ApiErrorPayload, UploadedFile, UploadResponse } from "@inkwell/common";

const PLACEHOLDER_API_URL = /^https?:\/\/(?:www\.)?your-api-host\.example\.com(?:\/|$)/i;

export function resolveApiBase(raw: string | undefined): string {
  const configured = (raw ?? "").trim().replace(/\/$/, "");
  // Treat the legacy .env.example placeholder as unset so a stale Vercel
  // environment variable cannot point the same-origin deployment at a dead host.
  if (!configured || PLACEHOLDER_API_URL.test(configured)) return "/api/v1";
  return configured;
}

const API_BASE = resolveApiBase(import.meta.env.VITE_API_URL);

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];

  constructor(status: number, code: string, message: string, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type QueryValue = string | number | boolean | undefined | null;

export function buildQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
}

function networkError(error: unknown): never {
  if (error instanceof DOMException && error.name === "AbortError") throw error;
  throw new ApiError(
    0,
    "NETWORK_ERROR",
    "We couldn't reach the Inkwell API. Check your connection and try again.",
  );
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;

  let payload: unknown = null;
  let parsed = true;
  try {
    payload = await response.json();
  } catch {
    parsed = false;
    payload = null;
  }

  if (!response.ok) {
    const error = parsed ? (payload as ApiErrorPayload | null)?.error : undefined;
    throw new ApiError(
      response.status,
      error?.code ?? "REQUEST_FAILED",
      error?.message ?? "Something went wrong. Please try again.",
      error?.details ?? [],
    );
  }

  if (!parsed) {
    throw new ApiError(
      response.status,
      "INVALID_RESPONSE",
      "The server returned an unexpected response. Please try again.",
    );
  }

  return payload as T;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: "include",
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    networkError(error);
  }

  return parseResponse<T>(response);
}

/**
 * Uploads an image as multipart/form-data. The browser sets the multipart
 * Content-Type (with boundary) itself, so no Content-Type header is passed.
 */
export async function uploadImage(file: File, signal?: AbortSignal): Promise<UploadedFile> {
  const form = new FormData();
  form.append("file", file);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/uploads/image`, {
      method: "POST",
      headers: { Accept: "application/json" },
      credentials: "include",
      body: form,
      signal,
    });
  } catch (error) {
    networkError(error);
  }

  const payload = await parseResponse<UploadResponse>(response);
  return payload.upload;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}
