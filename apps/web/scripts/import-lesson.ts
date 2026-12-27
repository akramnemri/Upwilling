/**
 * Essai 5 spike: imports a Markdown file as a draft lesson.
 * Usage (apps/web): LESSON_FILE=path.md LESSON_MODULE=<module id> pnpm payload run scripts/import-lesson.ts
 */
import { readFile } from "node:fs/promises";

import { getPayload } from "payload";

import { getEnv } from "../src/lib/env";
import { lessonFromMarkdown } from "../src/modules/lms/services/markdown";
import config from "../src/payload.config";

if (getEnv().DEPLOY_ENV !== "local") {
  throw new Error("This spike script only runs with DEPLOY_ENV=local.");
}
const file = process.env.LESSON_FILE;
const moduleId = Number(process.env.LESSON_MODULE);
if (file === undefined || !Number.isSafeInteger(moduleId)) {
  throw new Error("Set LESSON_FILE and LESSON_MODULE.");
}
const payload = await getPayload({ config });
try {
  const { title, content, warnings } = lessonFromMarkdown(payload, await readFile(file, "utf8"));
  // An operator's script acts as the system; the lesson is a draft and still goes through review.
  const parent = await payload.findByID({
    collection: "modules",
    id: moduleId,
    draft: true,
    depth: 0,
    overrideAccess: true,
  });
  const lesson = await payload.create({
    collection: "lessons",
    data: { title, module: moduleId, position: 99, content, tenant: parent.tenant ?? null },
    draft: true,
    depth: 0,
    overrideAccess: true,
  });
  payload.logger.warn({ lesson: lesson.id, title, warnings }, "Lesson imported as a draft");
} finally {
  await payload.destroy();
}
