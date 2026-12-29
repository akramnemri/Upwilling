import type { AnalyticsEvent } from "../../analytics/definitions";

/**
 * The steps of an access to a course that are counted (Task 9.1; DA-03, ADR-043). Pure, without Payload or Next.js: shared by
 * the service that counts and the tests.
 */

/** In order. `opened` comes with the personal link, `ended` with the end or the withdrawal. */
export const LEARNING_STEPS = [
  "opened",
  "started",
  "quarter",
  "half",
  "three_quarters",
  "completed",
  "ended",
] as const;
export type LearningStep = (typeof LEARNING_STEPS)[number];

/**
 * What finishing a lesson reaches, the steps below included: a course of one lesson goes through them all at once, and somebody
 * who comes back with an old progress is where they are. Nothing without a finished lesson.
 */
export function stepsReached({ done, total }: { done: number; total: number }): LearningStep[] {
  if (done <= 0 || total <= 0) {
    return [];
  }
  const share = done / total;
  const steps: LearningStep[] = ["started"];
  if (share >= 0.25) steps.push("quarter");
  if (share >= 0.5) steps.push("half");
  if (share >= 0.75) steps.push("three_quarters");
  // As « terminé » in the learner's space: everything online is done.
  if (done >= total) steps.push("completed");
  return steps;
}

export type AccessOutcome = "finished" | "unfinished" | "withdrawn";

/** The event of each step. It names the course, never the person, the access or the lesson. */
export function learningEvent(
  step: Exclude<LearningStep, "ended">,
  course: number,
): AnalyticsEvent {
  switch (step) {
    case "opened":
      return { name: "course_access_opened", properties: { course } };
    case "started":
      return { name: "course_started", properties: { course } };
    case "quarter":
      return { name: "course_progressed", properties: { course, percent: 25 } };
    case "half":
      return { name: "course_progressed", properties: { course, percent: 50 } };
    case "three_quarters":
      return { name: "course_progressed", properties: { course, percent: 75 } };
    case "completed":
      return { name: "course_completed", properties: { course } };
  }
}
