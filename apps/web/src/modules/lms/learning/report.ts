/**
 * How the courses are followed, worked out from the counted events (Task 9.1; DA-03, ADR-043). Pure functions, free of Payload and
 * Next.js imports, run on the server only: an exact number of learners past the first step never leaves it.
 */

/** Below this many people nothing is said about a course: with a few of them, a number is about somebody. PROVISIONAL. */
export const SMALLEST_GROUP = 10;

export const LEARNING_EVENTS = [
  "course_access_opened",
  "course_started",
  "course_progressed",
  "course_completed",
  "course_access_ended",
] as const;

/** Events with the same name and properties, as the database adds them up. */
export type LearningEvents = {
  readonly name: string;
  readonly properties: Readonly<Record<string, unknown>>;
  readonly count: number;
};

export const REPORT_STEPS = ["started", "quarter", "half", "threeQuarters", "completed"] as const;
export type ReportStep = (typeof REPORT_STEPS)[number];

/**
 * A share of the people, in tens. 10 stands for « 10 or less » and 90 for « 90 or more »: « nobody » and « everybody » would say
 * something about each person of the group.
 */
export type Share = number;

export type CourseLine = {
  readonly courseId: number;
  /** Accesses opened, which the managers can already count in « Accès aux cours ». */
  readonly people: number;
  readonly steps: Readonly<Record<ReportStep, Share>>;
  /** The step before which most people stop, or null when no step stands out. */
  readonly stopsBefore: ReportStep | null;
  /** The access is over and the course was not finished. */
  readonly endedUnfinished: Share;
  readonly withdrawn: Share;
};
export type LearningReport = {
  /** Most people first. */
  readonly courses: readonly CourseLine[];
  /** Courses with fewer than SMALLEST_GROUP people: named, without any number. */
  readonly tooSmall: readonly number[];
};

/** Never above everybody, should a count have been lost on the way. */
const shareOf = (count: number, people: number): Share =>
  Math.min(90, Math.max(10, Math.round((count / people) * 10) * 10));

/** From the shares shown only, so it tells nothing more than they do. A tenth lost is not worth a name. */
function biggestStop(steps: Readonly<Record<ReportStep, Share>>): ReportStep | null {
  let before = 100;
  let found: ReportStep | null = null;
  let most = 10;
  for (const step of REPORT_STEPS) {
    const lost = before - steps[step];
    if (lost > most) {
      most = lost;
      found = step;
    }
    before = steps[step];
  }
  return found;
}

export function toLearningReport(events: readonly LearningEvents[]): LearningReport {
  const ids = new Set(
    events.flatMap(({ properties: { course } }) => (typeof course === "number" ? [course] : [])),
  );
  const courses: CourseLine[] = [];
  const tooSmall: number[] = [];
  for (const courseId of ids) {
    const count = (name: (typeof LEARNING_EVENTS)[number], property?: string, value?: unknown) =>
      events
        .filter(
          (event) =>
            event.name === name &&
            event.properties.course === courseId &&
            (property === undefined || event.properties[property] === value),
        )
        .reduce((total, event) => total + event.count, 0);
    const people = count("course_access_opened");
    if (people < SMALLEST_GROUP) {
      tooSmall.push(courseId);
      continue;
    }
    const share = (...of: Parameters<typeof count>) => shareOf(count(...of), people);
    const steps = {
      started: share("course_started"),
      quarter: share("course_progressed", "percent", 25),
      half: share("course_progressed", "percent", 50),
      threeQuarters: share("course_progressed", "percent", 75),
      completed: share("course_completed"),
    };
    courses.push({
      courseId,
      people,
      steps,
      stopsBefore: biggestStop(steps),
      endedUnfinished: share("course_access_ended", "outcome", "unfinished"),
      withdrawn: share("course_access_ended", "outcome", "withdrawn"),
    });
  }
  return {
    courses: courses.sort((a, b) => b.people - a.people || a.courseId - b.courseId),
    tooSmall: tooSmall.sort((a, b) => a - b),
  };
}
