// Copies the self-contained Express bundle and its runtime assets next to both
// serverless entrypoints (`api/` and `frontend/api/`) after `npm run build:vercel`.
// This keeps the deployment working whether the Vercel project's Root Directory
// is the repository root or `frontend/`. The copied artifacts are generated and
// gitignored; only `index.js` in each api directory is tracked.
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const bundlePath = path.join(repoRoot, "backend", "dist", "vercel", "vercel.cjs");
const bundleMapPath = `${bundlePath}.map`;
const openApiPath = path.join(repoRoot, "backend", "openapi.yaml");
const prismaClientDir = path.join(repoRoot, "node_modules", ".prisma", "client");

if (!fs.existsSync(bundlePath)) {
  throw new Error(`Missing Vercel backend bundle at ${bundlePath}. Run the backend build first.`);
}
if (!fs.existsSync(openApiPath)) {
  throw new Error(`Missing OpenAPI spec at ${openApiPath}.`);
}
if (!fs.existsSync(prismaClientDir)) {
  throw new Error(`Missing generated Prisma client at ${prismaClientDir}. Run prisma generate first.`);
}

const enginePattern =
  process.platform === "win32"
    ? /^query_engine-windows\.dll\.node$/
    : process.platform === "darwin"
      ? /^libquery_engine-darwin.*\.node$/
      : /^libquery_engine-.*\.so\.node$/;

const engineFiles = fs.readdirSync(prismaClientDir).filter((name) => enginePattern.test(name));
if (engineFiles.length === 0) {
  throw new Error(
    `No Prisma query engine matching ${enginePattern} found in ${prismaClientDir}. Run prisma generate.`,
  );
}

const generatedNames = new Set(["vercel.cjs", "vercel.cjs.map", "schema.prisma", "openapi.yaml"]);

function cleanGenerated(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (generatedNames.has(entry.name) || entry.name.endsWith(".node")) {
      fs.rmSync(path.join(dir, entry.name), { force: true });
    }
  }
}

function copyInto(dir) {
  cleanGenerated(dir);
  fs.copyFileSync(bundlePath, path.join(dir, "vercel.cjs"));
  if (fs.existsSync(bundleMapPath)) {
    fs.copyFileSync(bundleMapPath, path.join(dir, "vercel.cjs.map"));
  }
  fs.copyFileSync(openApiPath, path.join(dir, "openapi.yaml"));
  fs.copyFileSync(path.join(prismaClientDir, "schema.prisma"), path.join(dir, "schema.prisma"));
  for (const engine of engineFiles) {
    fs.copyFileSync(path.join(prismaClientDir, engine), path.join(dir, engine));
  }
}

for (const functionDir of [
  path.join(repoRoot, "api"),
  path.join(repoRoot, "frontend", "api"),
]) {
  fs.mkdirSync(functionDir, { recursive: true });
  copyInto(functionDir);
}

// Some Vercel project layouts resolve `outputDirectory: "dist"` from the repo
// root while the Vite app builds into `frontend/dist`. Keep a synced copy at
// the repo root so the same vercel.json works for either Root Directory.
const frontendDist = path.join(repoRoot, "frontend", "dist");
const rootDist = path.join(repoRoot, "dist");
if (!fs.existsSync(frontendDist)) {
  throw new Error(`Missing frontend build output at ${frontendDist}. Run the frontend build first.`);
}
fs.rmSync(rootDist, { recursive: true, force: true });
fs.cpSync(frontendDist, rootDist, { recursive: true });

console.log(
  `Prepared Vercel functions (api/, frontend/api/) with engine(s) ${engineFiles.join(", ")} and synced frontend/dist -> dist.`,
);
