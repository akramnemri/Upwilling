import { describe, expect, it } from "vitest";

import { daysAgo, sessionDates } from "./dates";

describe("sessionDates", () => {
  it("starts on a Monday at 9:00 in Paris, in winter and in summer", () => {
    // Wednesday 6 January 2027, then a day in June.
    expect(sessionDates(new Date("2027-01-06T10:00:00Z"), 4, 3)).toEqual({
      startsAt: "2027-02-08T08:00:00.000Z",
      endsAt: "2027-02-10T16:00:00.000Z",
    });
    expect(sessionDates(new Date("2027-05-19T10:00:00Z"), 4, 3).startsAt).toBe(
      "2027-06-21T07:00:00.000Z",
    );
  });

  it("keeps a Monday when the count falls on one", () => {
    expect(sessionDates(new Date("2027-01-04T23:30:00Z"), 1, 1).startsAt).toBe(
      "2027-01-11T08:00:00.000Z",
    );
  });

  it("moves to the next week rather than run on a public holiday", () => {
    // The week of 28 December 2026 holds 1 January.
    expect(sessionDates(new Date("2026-12-21T10:00:00Z"), 1, 5).startsAt).toBe(
      "2027-01-04T08:00:00.000Z",
    );
  });
});

it("dates an article in the past, at noon", () => {
  expect(daysAgo(new Date("2027-01-02T23:59:00Z"), 4)).toBe("2026-12-29T12:00:00.000Z");
});
