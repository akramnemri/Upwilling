import { describe, expect, it } from "vitest";

import {
  ANALYTICS_EVENT_NAMES,
  eventDay,
  eventRetentionLimit,
  keepAllowedProperties,
} from "./definitions";

describe("event names (docs/analytics/events.md)", () => {
  it.each(ANALYTICS_EVENT_NAMES)("%s is snake_case, 50 characters at most", (name) => {
    expect(name).toMatch(/^[a-z]+(_[a-z]+)+$/);
    expect(name.length).toBeLessThanOrEqual(50);
  });
});

describe("keepAllowedProperties", () => {
  const allowed = { kind: ["one_off", "recurring"], is_renewal: [true, false] };

  it("keeps listed properties with a listed value, false included", () => {
    expect(keepAllowedProperties(allowed, { kind: "one_off", is_renewal: false })).toEqual({
      kind: "one_off",
      is_renewal: false,
    });
  });

  it("removes unknown properties and unknown values", () => {
    expect(
      keepAllowedProperties(allowed, {
        kind: "personne@example.test",
        is_renewal: "true",
        email: "personne@example.test",
      }),
    ).toEqual({});
    expect(keepAllowedProperties({}, { email: "personne@example.test" })).toEqual({});
  });

  it("keeps a whole number within its limit, and nothing that only looks like one", () => {
    const numbers = { seats: { integerUpTo: 20 } };
    expect(keepAllowedProperties(numbers, { seats: 20 })).toEqual({ seats: 20 });
    for (const seats of [0, -1, 21, 1.5, Number.NaN, "3", null, [3]]) {
      expect(keepAllowedProperties(numbers, { seats }), String(seats)).toEqual({});
    }
  });
});

describe("eventDay", () => {
  it("keeps the day in Paris and never the time", () => {
    // 23:30 UTC is already the next day in Paris, in winter (+1) and in summer (+2).
    expect(eventDay(new Date("2027-01-31T23:30:00Z")).toISOString()).toBe(
      "2027-02-01T12:00:00.000Z",
    );
    expect(eventDay(new Date("2027-07-14T22:30:00Z")).toISOString()).toBe(
      "2027-07-15T12:00:00.000Z",
    );
    expect(eventDay(new Date("2027-07-14T21:59:59Z")).toISOString()).toBe(
      "2027-07-14T12:00:00.000Z",
    );
  });
});

describe("eventRetentionLimit", () => {
  it("goes back 13 months, to the month's last day when that day does not exist", () => {
    expect(eventRetentionLimit(new Date("2027-05-15T08:00:00Z")).toISOString()).toBe(
      "2026-04-15T12:00:00.000Z",
    );
    expect(eventRetentionLimit(new Date("2027-03-31T08:00:00Z")).toISOString()).toBe(
      "2026-02-28T12:00:00.000Z",
    );
  });
});
