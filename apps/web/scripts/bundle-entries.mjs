// Bundles the Node entry points that run outside Next.js into `dist/` (Task 1.1, decision D4):
// the worker container's process (with Payload since Task 3.4a), the Docker healthcheck and the migration
// container (Task 3.1b).
// The image needs no TypeScript runtime for them.
import { cp } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";

const common = {
  absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node24",
  // Stack traces point at the TypeScript sources (the image runs node with --enable-source-maps).
  sourcemap: true,
  logLevel: "info",
};

// Self-contained CommonJS files: pino and its dependencies call require() on Node built-ins, which an
// ESM bundle cannot do.
await build({
  ...common,
  entryPoints: { healthcheck: "src/healthcheck.ts" },
  outExtension: { ".js": ".cjs" },
  format: "cjs",
});

// The migration container and the worker: Payload, the Postgres adapter and our configuration in one ESM file
// each. Next.js
// bundles Payload into its own server chunks, so the standalone node_modules cannot serve these imports.
// ESM because Payload uses top-level await; the banner gives the CommonJS packages inside it a require().
const withPayload = {
  ...common,
  outExtension: { ".js": ".mjs" },
  format: "esm",
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
  // Development-only code paths of the Postgres adapter (schema push, migration generation): never reached here.
  external: ["drizzle-kit", "drizzle-kit/*", "esbuild", "pg-native"],
  // Admin styles imported by editor packages: irrelevant on the server.
  loader: { ".css": "empty", ".scss": "empty" },
};
await build({
  ...withPayload,
  entryPoints: {
    migrate: "src/jobs/migrate.ts",
    worker: "src/jobs/worker.ts",
    "receipt-check": "src/jobs/receipt-check.ts",
  },
  // Neither migrations nor today's jobs (emails) resize images, and sharp is native: a stand-in that throws if
  // called. A future image job must bring the real sharp into the image first.
  alias: { sharp: "./src/jobs/sharp-unavailable.ts" },
});

// The sample content draws images and stores them: the real sharp, found in the image's own node_modules (Dockerfile).
await build({
  ...withPayload,
  entryPoints: { "sample-content": "src/jobs/sample-content.ts" },
  external: [...withPayload.external, "sharp"],
});

// Files the worker reads next to its bundle to draw a receipt or an invoice (ADR-030): our fonts, and the character table that
// `unicode-properties` (pdfkit -> fontkit) opens as `./data.trie`.
const appRoot = new URL("..", import.meta.url);
await cp(new URL("src/lib/pdf/fonts", appRoot), new URL("dist/fonts", appRoot), {
  recursive: true,
});
const fromPdfkit = createRequire(createRequire(import.meta.url).resolve("pdfkit"));
const fromFontkit = createRequire(fromPdfkit.resolve("fontkit"));
await cp(
  new URL("data.trie", pathToFileURL(fromFontkit.resolve("unicode-properties"))),
  new URL("dist/data.trie", appRoot),
);
