import { defineConfig } from "tsup";

// Vercel entrypoint bundle: CommonJS so the root api/index.js function can
// `require` it directly without Vercel having to compile the backend's ESM
// TypeScript sources. Dependencies stay external and are traced by Vercel.
export default defineConfig({
  entry: ["src/vercel.ts"],
  format: ["cjs"],
  platform: "node",
  target: "node20",
  outDir: "dist/vercel",
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: ["@inkwell/common"],
  outExtension: () => ({ js: ".cjs" }),
});
