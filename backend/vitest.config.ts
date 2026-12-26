import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Integration tests can run against a remote managed Postgres (for example
    // Neon, where every round-trip costs ~250ms), so multi-request flows need
    // more headroom than Vitest's 5s/30s defaults. Local Postgres finishes far
    // sooner; these are only upper bounds.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
