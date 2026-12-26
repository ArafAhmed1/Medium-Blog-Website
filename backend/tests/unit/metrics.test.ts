import { beforeEach, describe, expect, it } from "vitest";
import {
  HTTP_DURATION_BUCKETS,
  incCounter,
  observeHistogram,
  renderMetrics,
  resetMetrics,
} from "../../src/lib/metrics";

describe("metrics registry", () => {
  beforeEach(() => {
    resetMetrics();
  });

  it("aggregates counters and sorts labels deterministically", () => {
    incCounter("inkwell_http_requests_total", {
      status: "200",
      method: "GET",
      route: "/api/v1/posts",
    });
    incCounter("inkwell_http_requests_total", {
      route: "/api/v1/posts",
      status: "200",
      method: "GET",
    });
    incCounter(
      "inkwell_http_requests_total",
      { status: "500", method: "POST", route: "/api/v1/posts" },
      3,
    );

    const output = renderMetrics();
    expect(output).toContain(
      'inkwell_http_requests_total{method="GET",route="/api/v1/posts",status="200"} 2',
    );
    expect(output).toContain(
      'inkwell_http_requests_total{method="POST",route="/api/v1/posts",status="500"} 3',
    );
    expect(output).toContain("# TYPE inkwell_http_requests_total counter");
  });

  it("escapes label values and supports label-less counters", () => {
    incCounter("inkwell_events_total", { note: 'say "hi"\\now\nnext' });
    incCounter("inkwell_plain_total");
    const output = renderMetrics();
    expect(output).toContain('inkwell_events_total{note="say \\"hi\\"\\\\now\\nnext"} 1');
    expect(output).toContain("inkwell_plain_total 1\n");
  });

  it("renders cumulative histogram buckets, sum, count and a single TYPE line", () => {
    const labels = { method: "GET", route: "/api/v1/posts" };
    observeHistogram("inkwell_http_request_duration_seconds", 0.5, labels);
    observeHistogram("inkwell_http_request_duration_seconds", 1.5, labels);

    const output = renderMetrics();
    expect(output.match(/# TYPE inkwell_http_request_duration_seconds histogram/g)).toHaveLength(1);
    const prefix = 'inkwell_http_request_duration_seconds_bucket{method="GET",route="/api/v1/posts",le=';
    expect(output).toContain(`${prefix}"0.005"} 0`);
    expect(output).toContain(`${prefix}"0.25"} 0`);
    expect(output).toContain(`${prefix}"0.5"} 1`);
    expect(output).toContain(`${prefix}"1"} 1`);
    expect(output).toContain(`${prefix}"2.5"} 2`);
    expect(output).toContain(`${prefix}"+Inf"} 2`);
    expect(output).toContain(
      'inkwell_http_request_duration_seconds_sum{method="GET",route="/api/v1/posts"} 2',
    );
    expect(output).toContain(
      'inkwell_http_request_duration_seconds_count{method="GET",route="/api/v1/posts"} 2',
    );
    // Every configured bucket is rendered.
    for (const bucket of HTTP_DURATION_BUCKETS) {
      expect(output).toContain(`${prefix}"${bucket}"}`);
    }
  });

  it("renders histogram series without labels", () => {
    observeHistogram("inkwell_custom_seconds", 0.1, {}, [0.05, 0.2]);
    const output = renderMetrics();
    expect(output).toContain('inkwell_custom_seconds_bucket{le="0.05"} 0');
    expect(output).toContain('inkwell_custom_seconds_bucket{le="0.2"} 1');
    expect(output).toContain('inkwell_custom_seconds_bucket{le="+Inf"} 1');
    expect(output).toContain("inkwell_custom_seconds_sum 0.1");
    expect(output).toContain("inkwell_custom_seconds_count 1");
  });

  it("includes process gauges and optional job queue gauges", () => {
    const output = renderMetrics({
      jobs: [
        { status: "PENDING", count: 4 },
        { status: "FAILED", count: 1 },
      ],
    });
    expect(output).toContain("# TYPE process_uptime_seconds gauge");
    expect(output).toMatch(/process_uptime_seconds \d+\.\d{3}/);
    expect(output).toContain("# TYPE process_resident_memory_bytes gauge");
    expect(output).toContain('inkwell_jobs{status="PENDING"} 4');
    expect(output).toContain('inkwell_jobs{status="FAILED"} 1');
    expect(output.endsWith("\n")).toBe(true);

    const withoutJobs = renderMetrics();
    expect(withoutJobs).not.toContain("inkwell_jobs{");
  });

  it("clears state with resetMetrics", () => {
    incCounter("inkwell_reset_total");
    observeHistogram("inkwell_reset_seconds", 0.2);
    resetMetrics();
    const output = renderMetrics();
    expect(output).not.toContain("inkwell_reset_total");
    expect(output).not.toContain("inkwell_reset_seconds");
  });
});
