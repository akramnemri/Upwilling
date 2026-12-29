import { createLocalReq, type Payload, type PayloadRequest, type TypedUser } from "payload";

import type { Lesson } from "../../../payload-types";
import { BY_POSITION } from "../collections/fields";
import { parseLessonId as parseId } from "../definitions";
import {
  accessState,
  type AccessState,
  type OutlineLesson,
  type OutlineModule,
  type Progress,
  progressOf,
  type Resume,
  resumeAt,
} from "../learner/rules";
import { fileBlocks } from "../used-files";
import { followedCourseIds, onlineCoursesOpen } from "./course-access";
import { findFollowedLesson } from "./followed-content";
import { readProgress } from "./lesson-progress";

/**
 * The learner space (Task 8.3, AC-04). `followedCourseIds` says which courses; everything is then read with the person's own rights,
 * which ask it again. The enrollments are read here to explain (dates, « à venir », « terminé »), never to open anything.
 */

type Titled = { title?: string | null };
const titleOf = (doc: Titled): string => doc.title ?? "";
const toDate = (value: string | null | undefined): Date | null => (value ? new Date(value) : null);
const idOf = (relation: number | { id: number } | null | undefined): number | null =>
  typeof relation === "object" ? (relation?.id ?? null) : (relation ?? null);

/** What is online in these courses, in order, with what the person did. A lesson counts and shows only through here. */
async function outlinesOf(
  req: PayloadRequest,
  user: TypedUser,
  courseIds: number[],
): Promise<Map<number, OutlineModule[]>> {
  const mine = {
    where: { course: { in: courseIds } },
    sort: BY_POSITION,
    depth: 0,
    pagination: false,
    user,
    overrideAccess: false,
    req,
  };
  const modules = await req.payload.find({
    collection: "modules",
    select: { title: true, course: true },
    ...mine,
  });
  const lessons = await req.payload.find({
    collection: "lessons",
    select: { title: true, module: true },
    ...mine,
  });
  const progress = await readProgress(req.payload, user.id);

  const outlines = new Map<number, OutlineModule[]>(courseIds.map((id) => [id, []]));
  for (const { id, course, ...rest } of modules.docs) {
    const own: OutlineLesson[] = lessons.docs
      .filter((lesson) => idOf(lesson.module) === id)
      .map((lesson) => ({
        id: lesson.id,
        title: titleOf(lesson),
        done: (progress.get(lesson.id)?.doneAt ?? null) !== null,
        openedAt: progress.get(lesson.id)?.openedAt ?? null,
      }));
    // A module whose lessons are all held back has nothing to show yet.
    if (own.length > 0) {
      outlines.get(idOf(course) ?? 0)?.push({ id, title: titleOf(rest), lessons: own });
    }
  }
  return outlines;
}

const lessonsOf = (modules: readonly OutlineModule[]): OutlineLesson[] =>
  modules.flatMap(({ lessons }) => lessons);

/** Every access this account opened, the one to show first for each course: running or coming, then the latest. */
async function ownEnrollments(req: PayloadRequest, userId: number, now: Date) {
  const { docs } = await req.payload.find({
    collection: "enrollments",
    where: { learner: { equals: userId } },
    select: { course: true, status: true, startsAt: true, endsAt: true },
    sort: "-id",
    depth: 0,
    pagination: false,
    overrideAccess: true, // the person's own; learners have no right on the collection, which holds more
    req,
  });
  const enrollments = docs.map(({ course, status, startsAt, endsAt }) => ({
    course: idOf(course) ?? 0,
    status,
    startsAt: toDate(startsAt),
    endsAt: toDate(endsAt),
  }));
  const isRunning = (enrollment: (typeof enrollments)[number]) =>
    !["over", "withdrawn"].includes(accessState(enrollment, false, now));
  const byCourse = new Map<number, (typeof enrollments)[number]>();
  for (const enrollment of [
    ...enrollments.filter(isRunning),
    ...enrollments.filter((other) => !isRunning(other)),
  ]) {
    if (!byCourse.has(enrollment.course)) {
      byCourse.set(enrollment.course, enrollment);
    }
  }
  return byCourse;
}

export type MyCourse = {
  id: number;
  title: string;
  state: AccessState;
  startsAt: Date | null;
  endsAt: Date | null;
  /** Null unless `open`. */
  progress: Progress | null;
};

/** « Mes formations », or null while the academy closed its online courses. */
export async function findMyCourses(
  payload: Payload,
  user: TypedUser,
  now: Date = new Date(),
): Promise<MyCourse[] | null> {
  const req = await createLocalReq({ user }, payload);
  if (!(await onlineCoursesOpen(req))) {
    return null;
  }
  const enrollments = await ownEnrollments(req, user.id, now);
  if (enrollments.size === 0) {
    return [];
  }
  const followed = await followedCourseIds(req, now);
  const titles = await payload.find({
    collection: "courses",
    where: { id: { in: [...enrollments.keys()] } },
    select: { title: true },
    sort: "title",
    depth: 0,
    pagination: false,
    overrideAccess: true, // only the title, which their invitation already gave them
    req,
  });
  const outlines =
    followed.length === 0 ? new Map<number, never>() : await outlinesOf(req, user, followed);
  return titles.docs.flatMap(({ id, ...course }) => {
    const enrollment = enrollments.get(id);
    if (enrollment === undefined) {
      return [];
    }
    const state = accessState(enrollment, followed.includes(id), now);
    return [
      {
        id,
        title: titleOf(course),
        state,
        startsAt: enrollment.startsAt,
        endsAt: enrollment.endsAt,
        progress: state === "open" ? progressOf(lessonsOf(outlines.get(id) ?? [])) : null,
      },
    ];
  });
}

export type FollowedCourse = {
  id: number;
  title: string;
  summary: string | null;
  endsAt: Date | null;
  modules: OutlineModule[];
  progress: Progress;
  resume: Resume | null;
};

/** A course the person follows now, or null: unknown and refused are the same. */
export async function findFollowedCourse(
  payload: Payload,
  user: TypedUser,
  rawId: string,
  now: Date = new Date(),
): Promise<FollowedCourse | null> {
  const id = parseId(rawId);
  const req = await createLocalReq({ user }, payload);
  if (id === null || !(await followedCourseIds(req, now)).includes(id)) {
    return null;
  }
  const { docs } = await payload.find({
    collection: "courses",
    where: { id: { equals: id } },
    select: { title: true, summary: true },
    depth: 0,
    limit: 1,
    user,
    overrideAccess: false,
    req,
  });
  const course = docs[0];
  if (course === undefined) {
    return null;
  }
  const modules = (await outlinesOf(req, user, [id])).get(id) ?? [];
  const lessons = lessonsOf(modules);
  return {
    id,
    title: titleOf(course),
    summary: course.summary ?? null,
    endsAt: (await ownEnrollments(req, user.id, now)).get(id)?.endsAt ?? null,
    modules,
    progress: progressOf(lessons),
    resume: resumeAt(lessons),
  };
}

export type CourseMaterial = {
  id: number;
  label: string;
  filename: string;
  size: number;
  lesson: { id: number; title: string };
};

/** The files to download of a followed course, once each, in the order of its lessons. Images stay in their lesson. */
export async function findCourseMaterials(
  payload: Payload,
  user: TypedUser,
  course: Pick<FollowedCourse, "id" | "modules">,
): Promise<CourseMaterial[]> {
  const req = await createLocalReq({ user }, payload);
  const mine = { depth: 0, pagination: false, user, overrideAccess: false, req } as const;
  const { docs } = await payload.find({
    collection: "lessons",
    where: { course: { equals: course.id } },
    select: { content: true },
    ...mine,
  });
  const contents = new Map(docs.map(({ id, content }) => [id, content]));
  const first = new Map<number, Pick<CourseMaterial, "label" | "lesson">>();
  for (const { id, title } of lessonsOf(course.modules)) {
    for (const { kind, file, label } of fileBlocks(contents.get(id))) {
      if (kind === "resource" && !first.has(file)) {
        first.set(file, { label, lesson: { id, title } });
      }
    }
  }
  if (first.size === 0) {
    return [];
  }
  const files = await payload.find({
    collection: "course-files",
    where: { id: { in: [...first.keys()] } },
    select: { filename: true, filesize: true },
    ...mine,
  });
  const byId = new Map(files.docs.map((file) => [file.id, file]));
  return [...first].flatMap(([id, { label, lesson }]) => {
    const file = byId.get(id);
    const filename = file?.filename ?? "";
    return file === undefined || filename === ""
      ? []
      : [{ id, label: label || filename, filename, size: file.filesize ?? 0, lesson }];
  });
}

export type LessonPage = {
  lesson: Lesson;
  course: FollowedCourse;
  /** Null for a lesson that left the outline this very moment. */
  place: {
    number: number;
    done: boolean;
    previous: OutlineLesson | null;
    next: OutlineLesson | null;
  } | null;
};

/** One lesson with the way around it. */
export async function findLessonPage(
  payload: Payload,
  user: TypedUser,
  rawId: string,
): Promise<LessonPage | null> {
  const lesson = await findFollowedLesson(payload, user, rawId);
  const course =
    lesson === null
      ? null
      : await findFollowedCourse(payload, user, String(idOf(lesson.course) ?? ""));
  if (lesson === null || course === null) {
    return null;
  }
  const lessons = lessonsOf(course.modules);
  const index = lessons.findIndex(({ id }) => id === lesson.id);
  const here = lessons[index];
  return {
    lesson,
    course,
    place:
      here === undefined
        ? null
        : {
            number: index + 1,
            done: here.done,
            previous: lessons[index - 1] ?? null,
            next: lessons[index + 1] ?? null,
          },
  };
}
