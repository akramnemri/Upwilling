import { describe, expect, it } from "vitest";

import { monthsAgo } from "./retention";

describe("monthsAgo", () => {
  it.each([
    ["2027-05-15T08:30:00.000Z", 12, "2026-05-15T08:30:00.000Z"],
    ["2028-02-29T08:30:00.000Z", 12, "2027-02-28T08:30:00.000Z"],
    ["2027-03-31T08:30:00.000Z", 1, "2027-02-28T08:30:00.000Z"],
    ["2027-01-31T08:30:00.000Z", 2, "2026-11-30T08:30:00.000Z"],
  ])("%s, %i months ago", (now, months, expected) => {
    expect(monthsAgo(new Date(now), months).toISOString()).toBe(expected);
  });
});
