import type { ZodError } from "zod";

export interface ErrorDetail {
  path: string;
  message: string;
}

/**
 * Domain error with a stable machine-readable code and a safe public message.
 * Anything that is not an ApiError is treated as an unexpected 500.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ErrorDetail[];

  constructor(status: number, code: string, message: string, details?: ErrorDetail[]) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }

  static badRequest(code: string, message: string): ApiError {
    return new ApiError(400, code, message);
  }

  static unauthorized(message = "You need to sign in to do that."): ApiError {
    return new ApiError(401, "UNAUTHORIZED", message);
  }

  static forbidden(message = "You do not have permission to do that."): ApiError {
    return new ApiError(403, "FORBIDDEN", message);
  }

  static notFound(message = "We couldn't find what you were looking for."): ApiError {
    return new ApiError(404, "NOT_FOUND", message);
  }

  static conflict(code: string, message: string): ApiError {
    return new ApiError(409, code, message);
  }

  static unprocessable(code: string, message: string, details?: ErrorDetail[]): ApiError {
    return new ApiError(422, code, message, details);
  }
}

export function validationError(error: ZodError): ApiError {
  const details: ErrorDetail[] = error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: issue.message,
  }));
  return ApiError.unprocessable(
    "VALIDATION_ERROR",
    details[0]?.message ?? "Please check the highlighted fields.",
    details,
  );
}
