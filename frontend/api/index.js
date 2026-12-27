// Vercel serverless entrypoint for projects rooted at `frontend/`.
// This directory inherits `"type": "module"` from frontend/package.json, so the
// handler uses ESM syntax while importing the prebuilt CommonJS Express bundle.
// `npm run build:vercel` writes `vercel.cjs`, the Prisma engine/schema, and the
// OpenAPI spec next to this file before Vercel packages it.
import entry from "./vercel.cjs";

const handler = entry.default ?? entry;
export default handler;
