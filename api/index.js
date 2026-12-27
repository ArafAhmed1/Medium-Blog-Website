// Vercel serverless entrypoint for projects rooted at the repository root.
// `npm run build:vercel` writes the self-contained Express bundle, Prisma
// engine/schema, and OpenAPI spec next to this file before Vercel packages it.
const entry = require("./vercel.cjs");

module.exports = entry.default ?? entry;
