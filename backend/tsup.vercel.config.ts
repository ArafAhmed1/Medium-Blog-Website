import { defineConfig } from "tsup";

// Vercel entrypoint bundle: CommonJS so the api/index.js functions can
// `require` it directly without Vercel having to compile the backend's ESM
// TypeScript sources. Bundle the JavaScript dependencies too so the function
// works regardless of whether Vercel's Root Directory is the repo root or
// `frontend/`. Only Prisma's native engine/schema and the OpenAPI spec are
// copied next to the bundle by scripts/prepare-vercel-functions.cjs.
export default defineConfig({
  entry: ["src/vercel.ts"],
  format: ["cjs"],
  platform: "node",
  target: "node20",
  outDir: "dist/vercel",
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: [/.*/],
  outExtension: () => ({ js: ".cjs" }),
});
