import { describe, expect, it } from "vitest";

import { addMonths, stateAt } from "./definitions";

const NOW = new Date("2027-03-01T10:00:00.000Z");
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

describe("stateAt", () => {
  it.each([
    ["no end", null, "active"],
    ["a millisecond before the end", at(1), "active"],
    ["at the end", NOW, "ended"],
    ["after the end", at(-1), "ended"],
  ] as const)("%s", (_name, endsAt, expected) => {
    expect(stateAt({ endsAt, claimed: true, hasLearner: true }, NOW)).toBe(expected);
  });

  it("nobody opened it yet: invited, until its end", () => {
    expect(stateAt({ endsAt: null, claimed: false, hasLearner: false }, NOW)).toBe("invited");
    expect(stateAt({ endsAt: NOW, claimed: false, hasLearner: false }, NOW)).toBe("ended");
  });

  it("the account was deleted: over", () => {
    expect(stateAt({ endsAt: null, claimed: true, hasLearner: false }, NOW)).toBe("ended");
  });
});

describe("addMonths", () => {
  it.each([
    ["2027-01-15T16:00:00.000Z", 12, "2028-01-15T16:00:00.000Z"],
    ["2028-02-29T16:00:00.000Z", 12, "2029-02-28T16:00:00.000Z"],
    ["2027-08-31T16:00:00.000Z", 1, "2027-09-30T16:00:00.000Z"],
  ])("%s + %i", (from, months, expected) => {
    expect(addMonths(new Date(from), months).toISOString()).toBe(expected);
  });
});
