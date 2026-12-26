import type { Request } from "express";
import type { z } from "zod";
import { validationError } from "./errors";

type SchemaOutput<T extends z.ZodType> = z.output<T>;

/**
 * Validates the JSON body already parsed by `express.json` (see `app.ts`).
 * Malformed JSON is rejected by the parser before a route runs.
 */
export function parseJson<T extends z.ZodType>(req: Request, schema: T): SchemaOutput<T> {
  const result = schema.safeParse(req.body);
  if (!result.success) throw validationError(result.error);
  return result.data;
}

export function parseQuery<T extends z.ZodType>(req: Request, schema: T): SchemaOutput<T> {
  const result = schema.safeParse(req.query);
  if (!result.success) throw validationError(result.error);
  return result.data;
}

export function parseParam<T extends string>(
  req: Request,
  name: string,
  schema: z.ZodType<T>,
): T {
  const result = schema.safeParse((req.params as Record<string, string | undefined>)[name]);
  if (!result.success) throw validationError(result.error);
  return result.data;
}
