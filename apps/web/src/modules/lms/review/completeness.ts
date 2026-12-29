import type { SanitizedServerEditorConfig } from "@payloadcms/richtext-lexical";
import {
  beforeChangeTraverseFields,
  deepCopyObjectSimple,
  type Field,
  type JsonObject,
  type PayloadRequest,
  type SanitizedCollectionConfig,
  type ValidationFieldError,
  type Where,
} from "payload";

import { lmsUser } from "../access";
import { BY_POSITION } from "../collections/fields";
import { NOT_YOUR_COURSE_MESSAGE, refuse, requireCourse } from "../hooks";
import { parseLessonId } from "../definitions";
import { lessonBlockLabel } from "../lesson-editor";
import { gapName, type CourseGap } from "./definitions";

/**
 * What a course still needs before it can go online. Drafts are saved incomplete, so Payload says nothing until the
 * publication, and then stops at the first lesson. This lists everything, without writing: the submission, the publication and the
 * « Relecture » panel all ask `courseGaps`. The rules are the fields' own: Payload's validation is run here as a publication runs it.
 */

/** A module, or a lesson that is not held back, as the publication takes it: the latest version. */
export function partsToPublish<Part extends "modules" | "lessons">(
  collection: Part,
  courseId: number,
): { collection: Part; where: Where; draft: true; depth: 0; pagination: false } {
  const inCourse: Where = { course: { equals: courseId } };
  return {
    collection,
    where:
      collection === "lessons" ? { and: [inCourse, { heldBack: { not_equals: true } }] } : inCourse,
    draft: true,
    depth: 0,
    pagination: false,
  };
}

/** The errors a publication of `data` would give, field by field. */
async function fieldErrors(
  req: PayloadRequest,
  collection: SanitizedCollectionConfig,
  document: JsonObject,
  fields: Field[] = collection.fields,
  part: JsonObject = document,
): Promise<ValidationFieldError[]> {
  const errors: ValidationFieldError[] = [];
  const siblingData = deepCopyObjectSimple(part);
  await beforeChangeTraverseFields({
    id: document.id as number,
    collection,
    context: {}, // nothing of this check is left to the hooks of the request
    data: part === document ? siblingData : document,
    doc: document,
    docWithLocales: {},
    errors,
    fieldLabelPath: "",
    fields,
    global: null,
    mergeLocaleActions: [],
    operation: "update",
    overrideAccess: true, // the caller checked the course
    parentIndexPath: "",
    parentPath: "",
    parentSchemaPath: "",
    req,
    siblingData,
    siblingDoc: part,
    siblingDocWithLocales: {},
  });
  return errors;
}

const sentence = ({ label, message, path }: ValidationFieldError): string =>
  `${typeof label === "string" && label !== "" ? label : path} : ${message}`;

type FieldsOfNode = NonNullable<SanitizedServerEditorConfig["features"]["getSubFields"]>;
type AnyNode = Parameters<NonNullable<ReturnType<FieldsOfNode["get"]>>>[0]["node"];
type TextNode = AnyNode & { children?: TextNode[]; fields?: { blockType?: string } };

/** What is missing in the blocks and links of a lesson, each named: the field's own answer does not say which one it is. */
async function contentProblems(
  req: PayloadRequest,
  collection: SanitizedCollectionConfig,
  lesson: JsonObject,
): Promise<string[]> {
  const field = collection.flattenedFields.find(({ name }) => name === "content");
  const editor = field?.type === "richText" ? field.editor : undefined;
  if (editor === undefined || editor === null || !("editorConfig" in editor)) {
    return [];
  }
  const { getSubFields, getSubFieldsData } = (editor.editorConfig as SanitizedServerEditorConfig)
    .features;
  const seen = new Map<string, number>();
  const found: { name: string; number: number; problems: string[] }[] = [];
  const visit = async (nodes: readonly TextNode[]): Promise<void> => {
    for (const node of nodes) {
      const fields = getSubFields?.get(node.type)?.({ node, req });
      const data = getSubFieldsData?.get(node.type)?.({ node, req });
      if (fields && data) {
        const block = node.fields?.blockType;
        const name = block === undefined ? "Lien" : `« ${lessonBlockLabel(block)} »`;
        const number = (seen.get(name) ?? 0) + 1;
        seen.set(name, number);
        const problems = (await fieldErrors(req, collection, lesson, fields, data)).map(sentence);
        if (problems.length > 0) {
          found.push({ name, number, problems });
        }
      }
      await visit(node.children ?? []);
    }
  };
  const content = lesson.content as { root?: TextNode } | null | undefined;
  await visit(content?.root?.children ?? []);
  return found.map(({ name, number, problems }) => {
    const which = (seen.get(name) ?? 0) > 1 ? `${name} n° ${String(number)}` : name;
    return `${which} — ${problems.join(" ")}`;
  });
}

async function lessonProblems(
  req: PayloadRequest,
  collection: SanitizedCollectionConfig,
  lesson: JsonObject,
): Promise<string[]> {
  const inContent = await contentProblems(req, collection, lesson);
  const own = (await fieldErrors(req, collection, lesson))
    // The text as a whole is refused for the same reason, in English: the blocks have just been named.
    .filter(({ path }) => path !== "content" || inContent.length === 0)
    .map(sentence);
  return [...own, ...inContent];
}

/** `course`: as it is about to be published; by default its latest version. The caller checked who asks. */
export async function courseGaps(
  req: PayloadRequest,
  courseId: number,
  course?: JsonObject,
): Promise<CourseGap[]> {
  const configs = req.payload.collections;
  const read = { overrideAccess: true as const, sort: BY_POSITION, req }; // the caller checked the course
  const data =
    course ??
    (await req.payload.findByID({
      collection: "courses",
      id: courseId,
      draft: true,
      depth: 0,
      joins: false,
      overrideAccess: true,
      req,
    }));
  const modules = await req.payload.find({
    ...partsToPublish("modules", courseId),
    ...read,
    joins: false,
  });
  const lessons = await req.payload.find({ ...partsToPublish("lessons", courseId), ...read });
  // Held back lessons count here: their module is not a forgotten one.
  const everyLesson = await req.payload.find({
    collection: "lessons",
    where: { course: { equals: courseId } },
    draft: true,
    select: { module: true },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  });
  const filled = new Set(everyLesson.docs.map((lesson) => lesson.module));

  const gaps: CourseGap[] = [];
  const add = (gap: CourseGap) => {
    if (gap.problems.length > 0) {
      gaps.push(gap);
    }
  };
  const inCourse = await fieldErrors(req, configs.courses.config, { ...data, id: courseId });
  // The academy alone chooses the training: the trainer is told, not stopped.
  const isTraining = ({ path }: ValidationFieldError) => path === "training";
  const at = { kind: "course", id: courseId, title: data.title as string | null } as const;
  add({ ...at, byAcademy: true, problems: inCourse.filter(isTraining).map(sentence) });
  add({
    ...at,
    byAcademy: false,
    problems: [
      ...inCourse.filter((error) => !isTraining(error)).map(sentence),
      ...(modules.docs.length === 0 ? ["Aucun module."] : []),
    ],
  });
  for (const part of modules.docs) {
    const errors = await fieldErrors(req, configs.modules.config, part);
    add({
      kind: "module",
      id: part.id,
      title: part.title,
      byAcademy: false,
      problems: [...errors.map(sentence), ...(filled.has(part.id) ? [] : ["Aucune leçon."])],
    });
  }
  for (const lesson of lessons.docs) {
    const problems = await lessonProblems(req, configs.lessons.config, lesson);
    add({ kind: "lesson", id: lesson.id, title: lesson.title, byAcademy: false, problems });
  }
  return gaps;
}

/** Everything at once, in one message; the panel gives the detail. */
export function refuseIncomplete(gaps: readonly CourseGap[], before: string): void {
  if (gaps.length > 0) {
    throw refuse(
      `Le cours est à compléter avant ${before} : ${gaps.map(gapName).join(" ; ")}. Le détail est dans « Relecture », en bas du cours.`,
    );
  }
}

/** `GET /api/courses/<id>/gaps`, for the panel: managers and the course's trainer. */
export async function readCourseGaps(req: PayloadRequest): Promise<Response> {
  if ((await lmsUser(req)) === null) {
    throw refuse(NOT_YOUR_COURSE_MESSAGE, 404);
  }
  const id = parseLessonId(String(req.routeParams?.id)) ?? 0;
  await requireCourse(req, id);
  return Response.json(
    { gaps: await courseGaps(req, id) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
