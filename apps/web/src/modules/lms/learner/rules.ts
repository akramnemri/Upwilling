/**
 * What the learner space shows (Task 8.3, AC-04; ADR-038): state of an access, progress, where to resume. No Payload or Next.js
 * import: shared by the services, the pages and the tests. None of it gives an access: services/course-access.ts decides.
 */
import { RETENTION_MONTHS } from "../../core/retention";

/**
 * - `open`: may be followed now;
 * - `unavailable`: the dates are right, but the academy took the course offline;
 * - `upcoming`, `over`, `withdrawn`: not followed now.
 */
export type AccessState = "open" | "unavailable" | "upcoming" | "over" | "withdrawn";

export type AccessFacts = {
  status: "invited" | "active" | "ended" | "withdrawn";
  startsAt: Date | null;
  endsAt: Date | null;
};

/** `followed` is the answer of `followedCourseIds` for this course: the dates below only explain a refusal. */
export function accessState(facts: AccessFacts, followed: boolean, now: Date): AccessState {
  if (facts.status === "withdrawn") {
    return "withdrawn";
  }
  if (facts.status !== "active" || (facts.endsAt !== null && facts.endsAt <= now)) {
    return "over";
  }
  if (facts.startsAt !== null && facts.startsAt > now) {
    return "upcoming";
  }
  return followed ? "open" : "unavailable";
}

export type OutlineLesson = {
  id: number;
  title: string;
  done: boolean;
  /** Last time the person opened it, or null. */
  openedAt: Date | null;
};
export type OutlineModule = { id: number; title: string; lessons: OutlineLesson[] };

export type Progress = { done: number; total: number; percent: number; finished: boolean };

/** Counted over the lessons online now: one added later lowers the percentage, one taken offline no longer counts. */
export function progressOf(lessons: readonly OutlineLesson[]): Progress {
  const total = lessons.length;
  const done = lessons.filter((lesson) => lesson.done).length;
  return {
    done,
    total,
    // Rounded down: 100 % only when everything is done.
    percent: total === 0 ? 0 : Math.floor((done / total) * 100),
    finished: total > 0 && done === total,
  };
}

export type Resume = { kind: "start" | "continue" | "again"; lesson: OutlineLesson };

/**
 * The lesson opened last, or, when it is done, the next one that is not, starting over from the first. Null without any lesson.
 */
export function resumeAt(lessons: readonly OutlineLesson[]): Resume | null {
  const [first] = lessons;
  if (first === undefined) {
    return null;
  }
  const last = lessons.reduce(
    (latest, lesson, index) =>
      (lesson.openedAt?.getTime() ?? 0) > (lessons[latest]?.openedAt?.getTime() ?? 0)
        ? index
        : latest,
    0,
  );
  const next = [...lessons.slice(last), ...lessons.slice(0, last)].find(({ done }) => !done);
  if (next === undefined) {
    return { kind: "again", lesson: first };
  }
  const started = lessons.some(({ done, openedAt }) => done || openedAt !== null);
  return { kind: started ? "continue" : "start", lesson: next };
}

/** Progress is erased this long after the person's last access to the course ended. PROVISIONAL (ADR-038). */
export const PROGRESS_RETENTION_MONTHS = RETENTION_MONTHS.lessonProgress;
