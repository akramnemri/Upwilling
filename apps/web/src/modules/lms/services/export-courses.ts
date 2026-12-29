import type { Payload, PayloadRequest } from "payload";

import { normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadSettings } from "../../../lib/payload-settings";
import { lmsUser } from "../access";
import { parseLessonId as parseId } from "../definitions";
import {
  archive,
  courseFolder,
  type ExportedFile,
  fileSafe,
  fingerprint,
  type PublishedCourse,
} from "../exports/course-folder";
import { type ExportStorage, folderStorage } from "../exports/storage";

/** Different exports kept, the oldest leave first. One is written only when the published courses changed. */
export const MAX_EXPORTS = 30;

/** Date first, so names sort by age; then the fingerprint of the content. */
const EXPORT_NAME = /^cours-\d{8}-\d{6}-([\da-f]{12})\.zip$/;

/**
 * The daily export of the published courses (ADR-009, Task 8.5), run by the worker. Never throws: the housekeeping would
 * otherwise start again every ten seconds. Returns how many exports were written.
 */
export async function exportPublishedCourses(
  payload: Payload,
  {
    storage = defaultStorage(),
    now = new Date(),
  }: { storage?: ExportStorage | null; now?: Date } = {},
): Promise<number> {
  const logger = getLogger().child({ operation: "lms.exportCourses" });
  if (storage === null) {
    logger.warn("course export: COURSE_EXPORTS_DIR is not set, nothing is exported");
    return 0;
  }
  try {
    const { docs } = await payload.find({
      collection: "courses",
      where: { _status: { equals: "published" } },
      select: {},
      sort: "id",
      depth: 0,
      pagination: false,
      overrideAccess: true, // the system's own copy, for the people who run the server
    });
    const files: ExportedFile[] = [];
    for (const { id } of docs) {
      const course = await publishedCourse(payload, id);
      files.push(...(course === null ? [] : courseFolder(course)));
    }
    // Nothing online: the exports of before are worth more than an empty one.
    if (files.length === 0) {
      return 0;
    }
    const exports = (await storage.list()).filter((name) => EXPORT_NAME.test(name)).sort(byName);
    const content = fingerprint(files);
    if (EXPORT_NAME.exec(exports.at(-1) ?? "")?.[1] === content) {
      return 0;
    }
    const stamp = now.toISOString().slice(0, 19).replace("T", "-").replace(/[-:]/g, "");
    const name = `cours-${stamp.slice(0, 8)}-${stamp.slice(8)}-${content}.zip`;
    await storage.put(name, archive(files));
    // Only after the new one is safe.
    for (const old of [...exports, name].sort(byName).slice(0, -MAX_EXPORTS)) {
      await storage.remove(old);
    }
    logger.info({ courses: docs.length, name }, "course export written");
    return 1;
  } catch (error) {
    logger.error({ err: normalizeError(error) }, "course export failed, tried again tomorrow");
    return 0;
  }
}

/** The names start with the date: the oldest first. */
const byName = (a: string, b: string) => (a < b ? -1 : 1);

function defaultStorage(): ExportStorage | null {
  const { courseExportsDir } = getPayloadSettings();
  return courseExportsDir === undefined ? null : folderStorage(courseExportsDir);
}

/** `GET /api/courses/<id>/markdown`: the archive of one published course, for the academy's managers. */
export async function downloadCourse(req: PayloadRequest): Promise<Response> {
  const id = parseId(String(req.routeParams?.id));
  const isManager = (await lmsUser(req))?.kind === "manager";
  const course = id === null || !isManager ? null : await publishedCourse(req.payload, id);
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (course === null) {
    return new Response(null, { status: 404, headers });
  }
  return new Response(Buffer.from(archive(courseFolder(course))), {
    headers: {
      ...headers,
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${fileSafe(course.title)}.zip"`,
    },
  });
}

/** What is online now, drafts excluded, in French and in the order of the course. Only the fields named here are read. */
async function publishedCourse(payload: Payload, id: number): Promise<PublishedCourse | null> {
  const online = { _status: { equals: "published" } };
  const inCourse = { and: [{ course: { equals: id } }, online] };
  // The callers decide who may ask; nothing below is about a person.
  const query = { depth: 0, pagination: false, locale: "fr", overrideAccess: true } as const;
  const [courses, modules, lessons, files] = await Promise.all([
    payload.find({
      collection: "courses",
      where: { and: [{ id: { equals: id } }, online] },
      select: { title: true, summary: true },
      ...query,
    }),
    payload.find({
      collection: "modules",
      where: inCourse,
      select: { title: true },
      sort: ["position", "id"],
      ...query,
    }),
    payload.find({
      collection: "lessons",
      where: inCourse,
      select: { title: true, content: true, module: true },
      sort: ["position", "id"],
      ...query,
    }),
    payload.find({
      collection: "course-files",
      where: { course: { equals: id } },
      select: { filename: true, mimeType: true, filesize: true },
      ...query,
    }),
  ]);
  const course = courses.docs[0];
  if (course === undefined) {
    return null;
  }
  return {
    id,
    title: course.title,
    summary: course.summary ?? "",
    modules: modules.docs.map((part) => ({
      title: part.title,
      lessons: lessons.docs
        .filter((lesson) => lesson.module === part.id)
        .map(({ title, content }) => ({ title, content })),
    })),
    files: files.docs.map((file) => ({
      id: file.id,
      name: file.filename ?? "",
      type: file.mimeType ?? "",
      bytes: file.filesize ?? 0,
    })),
  };
}
