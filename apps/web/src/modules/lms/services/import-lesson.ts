import type { PayloadRequest } from "payload";

import { getLogger } from "../../../lib/logger";
import type { Lesson } from "../../../payload-types";
import { lmsUser, updateCoursePart } from "../access";
import { parseLessonId } from "../definitions";
import type { KnownFile } from "../markdown/file-names";
import { markdownToLesson, type Remark } from "../markdown/markdown-to-lesson";
import { readMarkdown } from "../markdown/read-markdown";

/** Reasons and remarks shown at once: a file that is not Markdown would give thousands. */
const MAX_REMARKS = 50;

/** What the button of the lesson receives. `saved` is false when the file was only checked. */
export type LessonImportAnswer = {
  readonly accepted: boolean;
  readonly saved: boolean;
  readonly title: string | null;
  /** Reasons of a refusal, or what was adapted. */
  readonly remarks: readonly Remark[];
  /** Those left out of `remarks`. */
  readonly more: number;
};

const answer = (
  status: number,
  accepted: boolean,
  remarks: readonly Remark[],
  { saved = false, title = null }: { saved?: boolean; title?: string | null } = {},
) => {
  // `<b>` and `</b>` on one line are one thing to correct. The page also counts on it for its keys.
  const different = [
    ...new Map(remarks.map((remark) => [`${remark.line} ${remark.message}`, remark])).values(),
  ];
  return Response.json(
    {
      accepted,
      saved,
      title,
      remarks: different.slice(0, MAX_REMARKS),
      more: Math.max(0, different.length - MAX_REMARKS),
    } satisfies LessonImportAnswer,
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
};

const refusal = (status: number, message: string) => answer(status, false, [{ line: 0, message }]);

/**
 * `POST /api/lessons/<id>/markdown`: a Markdown file becomes the content of the lesson, as a draft (Task 8.5). Only
 * checked, unless `?save=true`. Saved with the person's own rights: the hooks and rules of an ordinary save apply, and
 * the previous content stays in the versions.
 */
export async function importLesson(req: PayloadRequest): Promise<Response> {
  const lesson = await writableLesson(req);
  if (lesson === null) {
    return refusal(404, "Cette leçon n’existe pas ou vous ne pouvez pas la modifier.");
  }
  const file = await readMarkdown(req.body);
  if (!file.ok) {
    return refusal(400, file.problem);
  }
  const result = markdownToLesson(file.text, await courseFiles(req, lesson));
  if (!result.ok) {
    return answer(200, false, result.refusals);
  }
  const { title, content, remarks } = result.lesson;
  if (req.searchParams.get("save") !== "true") {
    return answer(200, true, remarks, { title });
  }
  try {
    await req.payload.update({
      collection: "lessons",
      id: lesson.id,
      data: { content, ...(title === null ? {} : { title }) },
      draft: true,
      depth: 0,
      user: req.user,
      overrideAccess: false,
      // Somebody else has the lesson open: their next save would undo the import.
      overrideLock: false,
      req,
    });
  } catch (error) {
    const known = error as { status?: unknown; isPublic?: unknown; message?: unknown };
    if (known.status === 423) {
      return refusal(
        423,
        "Une autre personne modifie cette leçon en ce moment. Réessayez plus tard.",
      );
    }
    if (known.isPublic === true && typeof known.message === "string") {
      return refusal(400, known.message);
    }
    throw error;
  }
  getLogger().info(
    { operation: "lms.importLesson", lesson: lesson.id, remarks: remarks.length },
    "a lesson was imported from Markdown",
  );
  return answer(200, true, remarks, { title, saved: true });
}

/** The lesson as it is being prepared, when the person may write it; learners may only read. */
async function writableLesson(req: PayloadRequest): Promise<Lesson | null> {
  const id = parseLessonId(String(req.routeParams?.id));
  if (id === null || (await lmsUser(req)) === null) {
    return null;
  }
  const allowed = await updateCoursePart({ req, id });
  if (allowed === false) {
    return null;
  }
  const { docs } = await req.payload.find({
    collection: "lessons",
    where: { and: [{ id: { equals: id } }, ...(allowed === true ? [] : [allowed])] },
    draft: true,
    depth: 0,
    limit: 1,
    user: req.user,
    overrideAccess: false,
    req,
  });
  return docs[0] ?? null;
}

async function courseFiles(req: PayloadRequest, { course }: Lesson): Promise<KnownFile[]> {
  const courseId = typeof course === "object" ? course?.id : course;
  const { docs } = await req.payload.find({
    collection: "course-files",
    where: { course: { equals: courseId ?? 0 } },
    select: { filename: true, mimeType: true },
    depth: 0,
    pagination: false,
    user: req.user,
    overrideAccess: false,
    req,
  });
  return docs.map(({ id, filename, mimeType }) => ({
    id,
    filename: filename ?? "",
    mimeType: mimeType ?? "",
  }));
}
