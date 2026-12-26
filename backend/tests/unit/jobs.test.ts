import { describe, expect, it } from "vitest";
import {
  DEFAULT_JOB_MAX_ATTEMPTS,
  STALE_JOB_MS,
  backoffMs,
} from "../../src/jobs/queue";
import { xmlEscape } from "../../src/routes/feeds";

describe("job queue backoff", () => {
  it("doubles the delay per attempt starting at two seconds", () => {
    expect(backoffMs(1)).toBe(2_000);
    expect(backoffMs(2)).toBe(4_000);
    expect(backoffMs(3)).toBe(8_000);
    expect(backoffMs(4)).toBe(16_000);
  });

  it("treats zero or negative attempt counts like a first failure", () => {
    expect(backoffMs(0)).toBe(2_000);
    expect(backoffMs(-3)).toBe(2_000);
  });

  it("caps the delay at five minutes", () => {
    expect(backoffMs(9)).toBe(5 * 60_000);
    expect(backoffMs(50)).toBe(5 * 60_000);
  });

  it("uses sensible queue defaults", () => {
    expect(DEFAULT_JOB_MAX_ATTEMPTS).toBe(5);
    expect(STALE_JOB_MS).toBe(5 * 60_000);
  });
});

describe("xmlEscape", () => {
  it("escapes characters that would break RSS or sitemap XML", () => {
    expect(xmlEscape(`Tom & Jerry's <b>"tags"</b>`)).toBe(
      "Tom &amp; Jerry&apos;s &lt;b&gt;&quot;tags&quot;&lt;/b&gt;",
    );
  });

  it("leaves ordinary prose untouched", () => {
    expect(xmlEscape("A calm essay about design systems.")).toBe(
      "A calm essay about design systems.",
    );
  });
});
