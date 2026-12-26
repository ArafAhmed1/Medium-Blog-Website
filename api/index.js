// Vercel serverless entrypoint. `npm run build:vercel` compiles the Express app
// (and @inkwell/common) into backend/dist/vercel/vercel.cjs before Vercel traces
// this function, so no TypeScript/ESM compilation happens in the function.
const entry = require("../backend/dist/vercel/vercel.cjs");

module.exports = entry.default ?? entry;
