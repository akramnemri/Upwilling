import { describe, expect, it } from "vitest";

import { accessState, type OutlineLesson, progressOf, resumeAt } from "./rules";

const lesson = (id: number, done = false, openedAt: number | null = null): OutlineLesson => ({
  id,
  title: `Leçon ${String(id)}`,
  done,
  openedAt: openedAt === null ? null : new Date(openedAt),
});

describe("progressOf", () => {
  it.each([
    [[], { done: 0, total: 0, percent: 0, finished: false }],
    [[lesson(1), lesson(2)], { done: 0, total: 2, percent: 0, finished: false }],
    [[lesson(1, true), lesson(2, true)], { done: 2, total: 2, percent: 100, finished: true }],
  ])("%#", (lessons, expected) => {
    expect(progressOf(lessons)).toEqual(expected);
  });

  it("never says 100 % before the last lesson", () => {
    const lessons = Array.from({ length: 300 }, (_, id) => lesson(id, id > 0));
    expect(progressOf(lessons)).toMatchObject({ percent: 99, finished: false });
  });
});

describe("resumeAt", () => {
  const at = (lessons: OutlineLesson[]) => {
    const resume = resumeAt(lessons);
    return resume === null ? null : [resume.kind, resume.lesson.id];
  };

  it("nothing online", () => expect(at([])).toBeNull());
  it("never opened: the first lesson", () =>
    expect(at([lesson(1), lesson(2)])).toEqual(["start", 1]));
  it("left in the middle of a lesson, others skipped", () =>
    expect(at([lesson(1, false, 10), lesson(2), lesson(3, false, 20)])).toEqual(["continue", 3]));
  it("the last one opened is done: the next one to do", () =>
    expect(at([lesson(1), lesson(2, true, 20), lesson(3, true, 10), lesson(4)])).toEqual([
      "continue",
      4,
    ]));
  it("the end was reached with a lesson skipped: back to it", () =>
    expect(at([lesson(1, true, 5), lesson(2), lesson(3, true, 20)])).toEqual(["continue", 2]));
  it("all done: from the start", () =>
    expect(at([lesson(1, true, 5), lesson(2, true, 9)])).toEqual(["again", 1]));
});

describe("accessState", () => {
  const now = new Date("2027-03-01T08:00:00.000Z");
  const before = new Date(now.getTime() - 1);
  const after = new Date(now.getTime() + 1);
  const active = { status: "active", startsAt: before, endsAt: null } as const;
  it.each([
    [active, true, "open"],
    [{ ...active, startsAt: now, endsAt: after }, true, "open"],
    [active, false, "unavailable"],
    [{ ...active, startsAt: after }, false, "upcoming"],
    [{ ...active, endsAt: now }, false, "over"],
    [{ ...active, status: "ended" }, false, "over"],
    [{ ...active, status: "withdrawn", endsAt: after }, false, "withdrawn"],
  ] as const)("%o", (facts, followed, expected) => {
    expect(accessState(facts, followed, now)).toBe(expected);
  });
});
