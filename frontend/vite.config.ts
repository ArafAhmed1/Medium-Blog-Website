import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Keep large, rarely changing dependencies in their own long-lived chunks so
// app deploys don't invalidate them and no single chunk dominates the download.
function manualChunks(id: string): string | undefined {
  if (!id.includes("node_modules")) return undefined;
  if (id.includes("@tanstack")) return "query";
  if (/[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/.test(id)) {
    return "react";
  }
  if (/[\\/]node_modules[\\/](lucide-react|sonner)[\\/]/.test(id)) return "ui";
  if (
    /[\\/]node_modules[\\/](highlight\.js|lowlight|react-markdown|remark-[^\\/]+|rehype-[^\\/]+|unified|micromark[^\\/]*|mdast-[^\\/]+|hast-[^\\/]+|unist-[^\\/]+|vfile[^\\/]*|devlop|bail|trough|is-plain-obj|html-url-attributes|property-information|space-separated-tokens|comma-separated-tokens|decode-named-character-reference|character-entities[^\\/]*|estree-util-[^\\/]+|zwitch|longest-streak|markdown-table|ccount|escape-string-regexp|trim-lines|github-slugger)[\\/]/.test(
      id,
    )
  ) {
    return "markdown";
  }
  return "vendor";
}

const apiTarget = process.env.VITE_DEV_PROXY_TARGET ?? "http://localhost:8787";

// Same-origin API in dev and preview keeps HttpOnly session cookies simple, and
// /uploads is where locally stored cover images and avatars are served from.
const proxy = {
  "/api": { target: apiTarget, changeOrigin: false },
  "/uploads": { target: apiTarget, changeOrigin: false },
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: { manualChunks },
    },
  },
  server: {
    port: 5173,
    proxy,
  },
  preview: {
    port: 4173,
    proxy,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    restoreMocks: true,
  },
});
