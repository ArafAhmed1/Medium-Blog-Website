export const HTTP_DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

type Labels = Record<string, string>;

interface HistogramState {
  buckets: number[];
  counts: number[];
  sum: number;
  count: number;
}

interface HistogramSeries {
  name: string;
  labels: string;
  state: HistogramState;
}

const counters = new Map<string, number>();
const histograms = new Map<string, HistogramState>();

function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
}

function canonicalLabels(labels: Labels): string {
  return Object.keys(labels)
    .sort()
    .map((key) => `${key}="${escapeLabelValue(labels[key] ?? "")}"`)
    .join(",");
}

function formatLabels(labels: string, extra?: string): string {
  const merged = [labels, extra].filter(Boolean).join(",");
  return merged ? `{${merged}}` : "";
}

export function incCounter(name: string, labels: Labels = {}, value = 1): void {
  const key = `${name}${formatLabels(canonicalLabels(labels))}`;
  counters.set(key, (counters.get(key) ?? 0) + value);
}

export function observeHistogram(
  name: string,
  value: number,
  labels: Labels = {},
  buckets: number[] = HTTP_DURATION_BUCKETS,
): void {
  const key = `${name}${formatLabels(canonicalLabels(labels))}`;
  let state = histograms.get(key);
  if (!state) {
    state = { buckets, counts: buckets.map(() => 0), sum: 0, count: 0 };
    histograms.set(key, state);
  }
  state.sum += value;
  state.count += 1;
  for (let index = 0; index < state.buckets.length; index += 1) {
    if (value <= (state.buckets[index] ?? Infinity)) {
      state.counts[index] = (state.counts[index] ?? 0) + 1;
    }
  }
}

/** Clears all collected samples (used by unit tests). */
export function resetMetrics(): void {
  counters.clear();
  histograms.clear();
}

export interface MetricsSnapshotOptions {
  jobs?: Array<{ status: string; count: number }>;
}

function histogramSeries(): HistogramSeries[] {
  const series: HistogramSeries[] = [];
  for (const [key, state] of histograms) {
    const brace = key.indexOf("{");
    const name = brace === -1 ? key : key.slice(0, brace);
    const labels = brace === -1 ? "" : key.slice(brace + 1, -1);
    series.push({ name, labels, state });
  }
  return series;
}

/** Renders all metrics in Prometheus text exposition format (version 0.0.4). */
export function renderMetrics(options: MetricsSnapshotOptions = {}): string {
  const lines: string[] = [];

  lines.push("# HELP inkwell_http_requests_total Total HTTP requests handled by the API.");
  lines.push("# TYPE inkwell_http_requests_total counter");
  for (const [key, value] of counters) {
    lines.push(`${key} ${value}`);
  }

  // Group histogram series by metric name so each `# TYPE` line appears once.
  const seriesByMetric = new Map<string, HistogramSeries[]>();
  for (const series of histogramSeries()) {
    const group = seriesByMetric.get(series.name);
    if (group) group.push(series);
    else seriesByMetric.set(series.name, [series]);
  }
  for (const [name, group] of seriesByMetric) {
    lines.push(`# HELP ${name} ${name === "inkwell_http_request_duration_seconds" ? "HTTP request latency in seconds." : `${name} histogram.`}`);
    lines.push(`# TYPE ${name} histogram`);
    for (const { labels, state } of group) {
      state.buckets.forEach((bucket, index) => {
        lines.push(
          `${name}_bucket${formatLabels(labels, `le="${bucket}"`)} ${state.counts[index] ?? 0}`,
        );
      });
      lines.push(`${name}_bucket${formatLabels(labels, 'le="+Inf"')} ${state.count}`);
      lines.push(`${name}_sum${formatLabels(labels)} ${state.sum}`);
      lines.push(`${name}_count${formatLabels(labels)} ${state.count}`);
    }
  }

  const memory = process.memoryUsage();
  lines.push("# HELP process_uptime_seconds Process uptime in seconds.");
  lines.push("# TYPE process_uptime_seconds gauge");
  lines.push(`process_uptime_seconds ${process.uptime().toFixed(3)}`);
  lines.push("# HELP process_resident_memory_bytes Resident memory size in bytes.");
  lines.push("# TYPE process_resident_memory_bytes gauge");
  lines.push(`process_resident_memory_bytes ${memory.rss}`);
  lines.push("# HELP nodejs_heap_size_used_bytes Heap memory used in bytes.");
  lines.push("# TYPE nodejs_heap_size_used_bytes gauge");
  lines.push(`nodejs_heap_size_used_bytes ${memory.heapUsed}`);
  lines.push("# HELP nodejs_heap_size_total_bytes Heap memory allocated in bytes.");
  lines.push("# TYPE nodejs_heap_size_total_bytes gauge");
  lines.push(`nodejs_heap_size_total_bytes ${memory.heapTotal}`);

  if (options.jobs) {
    lines.push("# HELP inkwell_jobs Background jobs by status.");
    lines.push("# TYPE inkwell_jobs gauge");
    for (const job of options.jobs) {
      lines.push(`inkwell_jobs{status="${escapeLabelValue(job.status)}"} ${job.count}`);
    }
  }

  return `${lines.join("\n")}\n`;
}
