import { describe, expect, it } from "vitest";

import { type LearningEvents, SMALLEST_GROUP, toLearningReport } from "./report";

const event = (
  name: string,
  count: number,
  properties: Record<string, unknown> = {},
  course = 1,
): LearningEvents => ({ name, count, properties: { course, ...properties } });

/** Opened, started, quarter, half, three quarters, completed. */
const course = (counts: number[], id = 1): LearningEvents[] => [
  event("course_access_opened", counts[0] ?? 0, {}, id),
  event("course_started", counts[1] ?? 0, {}, id),
  event("course_progressed", counts[2] ?? 0, { percent: 25 }, id),
  event("course_progressed", counts[3] ?? 0, { percent: 50 }, id),
  event("course_progressed", counts[4] ?? 0, { percent: 75 }, id),
  event("course_completed", counts[5] ?? 0, {}, id),
];

describe("toLearningReport", () => {
  it("shows shares in tens and where most people stop", () => {
    const { courses, tooSmall } = toLearningReport([
      ...course([40, 33, 30, 13, 11, 10]),
      event("course_access_ended", 12, { outcome: "unfinished" }),
      event("course_access_ended", 9, { outcome: "finished" }),
    ]);
    expect(tooSmall).toEqual([]);
    expect(courses).toEqual([
      {
        courseId: 1,
        people: 40,
        steps: { started: 80, quarter: 80, half: 30, threeQuarters: 30, completed: 30 },
        stopsBefore: "half",
        endedUnfinished: 30,
        withdrawn: 10,
      },
    ]);
  });

  it("says nothing but the name of a course with fewer than ten people", () => {
    const { courses, tooSmall } = toLearningReport([
      ...course([SMALLEST_GROUP - 1, 9, 9, 9, 9, 9]),
      ...course([SMALLEST_GROUP, 5, 5, 5, 5, 5], 2),
    ]);
    expect(tooSmall).toEqual([1]);
    expect(courses.map(({ courseId }) => courseId)).toEqual([2]);
  });

  it("never tells « nobody » from « one in ten », nor « everybody » from « nine in ten »", () => {
    for (const people of [10, 11, 12, 15, 19]) {
      const none = toLearningReport(course([people, 0, 0, 0, 0, 0]));
      const one = toLearningReport(course([people, 1, 1, 1, 1, 1]));
      expect(none).toEqual(one);
      const all = toLearningReport(course([people, people, people, people, people, people]));
      const butOne = toLearningReport(
        course([people, people - 1, people - 1, people - 1, people - 1, people - 1]),
      );
      expect(all).toEqual(butOne);
    }
  });

  it("names no stop when no step stands out", () => {
    expect(toLearningReport(course([20, 20, 20, 20, 20, 20])).courses[0]?.stopsBefore).toBeNull();
    expect(toLearningReport(course([20, 4, 4, 4, 4, 4])).courses[0]?.stopsBefore).toBe("started");
  });

  it("the biggest courses first; nothing without an event", () => {
    const { courses } = toLearningReport([...course([12]), ...course([30], 2), ...course([12], 3)]);
    expect(courses.map(({ courseId }) => courseId)).toEqual([2, 1, 3]);
    expect(toLearningReport([])).toEqual({ courses: [], tooSmall: [] });
  });
});
