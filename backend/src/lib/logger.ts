export type LogLevel = "info" | "warn" | "error";

/**
 * Minimal structured logger: one JSON object per line, ready for any log
 * collector (Loki, CloudWatch, Datadog) without extra dependencies.
 */
export function createJsonLogger(
  service: string,
  sink: (line: string) => void = console.log,
): (message: string, level?: LogLevel, fields?: Record<string, unknown>) => void {
  return (message, level = "info", fields = {}) => {
    sink(
      JSON.stringify({
        level,
        time: new Date().toISOString(),
        service,
        msg: message,
        ...fields,
      }),
    );
  };
}
