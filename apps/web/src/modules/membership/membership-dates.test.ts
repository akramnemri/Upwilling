import { describe, expect, it } from "vitest";

import { formatDay, formatLastDay, periodEnd } from "./membership-dates";

const end = (startsAt: string, months = 12) => periodEnd(new Date(startsAt), months).toISOString();

describe("periodEnd", () => {
  it.each([
    ["in winter", "2026-12-28T15:00:00Z", "2027-12-27T23:00:00.000Z"],
    ["in summer", "2027-07-14T10:00:00Z", "2028-07-13T22:00:00.000Z"],
    [
      "at 0:30 in Paris, still the day before in UTC",
      "2027-07-13T22:30:00Z",
      "2028-07-13T22:00:00.000Z",
    ],
    ["on 29 February", "2028-02-29T12:00:00Z", "2029-02-28T23:00:00.000Z"],
    ["on 28 February before a leap year", "2027-02-28T12:00:00Z", "2028-02-27T23:00:00.000Z"],
    ["the day the clocks change", "2026-03-28T12:00:00Z", "2027-03-27T23:00:00.000Z"],
  ])("ends at midnight in Paris: %s", (_name, startsAt, expected) => {
    expect(end(startsAt)).toBe(expected);
  });

  it("ending on the days the clocks change in 2027 (28 March, 31 October)", () => {
    expect(end("2026-03-28T12:00:00Z", 12)).toBe("2027-03-27T23:00:00.000Z");
    expect(end("2026-10-31T12:00:00Z", 12)).toBe("2027-10-30T22:00:00.000Z");
  });

  it("chains renewals without a gap or a lost day", () => {
    const first = periodEnd(new Date("2028-02-29T12:00:00Z"), 12);
    expect(formatLastDay(first)).toBe("28 février 2029");
    expect(formatDay(first)).toBe("1er mars 2029");
    expect(formatLastDay(periodEnd(first, 12))).toBe("28 février 2030");
  });

  it("goes to the 1st when a shorter month has no such day", () => {
    expect(end("2027-08-31T12:00:00Z", 6)).toBe("2028-02-29T23:00:00.000Z");
  });
});
