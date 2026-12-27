/**
 * Essai 5 spike: synthetic LMS data, after `pnpm seed`. Local only, like the main seed.
 * Usage (apps/web): pnpm payload run scripts/lms-seed.ts
 */
import { readFile } from "node:fs/promises";

import { getPayload } from "payload";

import { getEnv } from "../src/lib/env";
import { lessonFromMarkdown } from "../src/modules/lms/services/markdown";
import config from "../src/payload.config";
import { seedLms } from "./lms-seed-data";

if (getEnv().DEPLOY_ENV !== "local") {
  throw new Error("The seed only runs with DEPLOY_ENV=local.");
}
const payload = await getPayload({ config });
try {
  const markdown = await readFile("tests/fixtures/lecon-gpio.md", "utf8");
  const result = await seedLms(payload, lessonFromMarkdown(payload, markdown).content);
  payload.logger.warn(result, "LMS seed done");
} finally {
  await payload.destroy();
}
