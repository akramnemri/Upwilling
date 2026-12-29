import { describe, expect, it } from "vitest";

import { ANALYTICS_EVENTS, SCREEN_ONLY_EVENTS } from "../../analytics/definitions";
import { type OutlineLesson, progressOf } from "../learner/rules";
import { LEARNING_EVENTS } from "./report";
import { learningEvent, LEARNING_STEPS, stepsReached } from "./steps";

describe("stepsReached", () => {
  it.each([
    [0, 4, []],
    [0, 0, []],
    [1, 5, ["started"]],
    [1, 4, ["started", "quarter"]],
    [2, 4, ["started", "quarter", "half"]],
    [2, 3, ["started", "quarter", "half"]],
    [3, 4, ["started", "quarter", "half", "three_quarters"]],
    [1, 1, ["started", "quarter", "half", "three_quarters", "completed"]],
  ])("%i of %i", (done, total, expected) => {
    expect(stepsReached({ done, total })).toEqual(expected);
  });

  it("is finished exactly when the learner's page says so", () => {
    for (let total = 0; total <= 12; total += 1) {
      for (let done = 0; done <= total; done += 1) {
        const lessons = Array.from({ length: total }, (_, id): OutlineLesson => ({
          id,
          title: "",
          done: id < done,
          openedAt: null,
        }));
        expect(stepsReached({ done, total }).includes("completed")).toBe(
          progressOf(lessons).finished,
        );
      }
    }
  });
});

describe("the events", () => {
  it("name the course and nothing else about anybody", () => {
    const allowed = LEARNING_EVENTS.map((name) => Object.keys(ANALYTICS_EVENTS[name].properties));
    expect(new Set(allowed.flat())).toEqual(new Set(["course", "percent", "outcome"]));
    for (const step of LEARNING_STEPS) {
      if (step !== "ended") {
        expect(learningEvent(step, 7)).toMatchObject({ properties: { course: 7 } });
      }
    }
  });

  it("are all kept out of the lists", () => {
    expect([...SCREEN_ONLY_EVENTS].sort()).toEqual([...LEARNING_EVENTS].sort());
  });
});
