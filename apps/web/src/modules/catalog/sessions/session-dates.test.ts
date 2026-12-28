import { describe, expect, it } from "vitest";

import { canMove, HOLD_MS, pendingUntil } from "./definitions";
import { formatMoment, formatSessionDates } from "./session-dates";

// Intl uses no-break spaces in places: only the words matter here.
const plain = (text: string) => text.replaceAll(/\s/g, " ");

describe("session dates on Paris time", () => {
  it("follows winter and summer time", () => {
    expect(plain(formatMoment(new Date("2027-01-12T08:00:00Z")))).toBe(
      "mardi 12 janvier 2027 à 9 h",
    );
    expect(plain(formatMoment(new Date("2027-07-13T07:30:00Z")))).toBe(
      "mardi 13 juillet 2027 à 9 h 30",
    );
  });

  it("uses the day it is in Paris, not in UTC", () => {
    expect(plain(formatMoment(new Date("2027-01-12T23:30:00Z")))).toBe(
      "mercredi 13 janvier 2027 à 0 h 30",
    );
  });

  it("shortens a session held on one day", () => {
    const start = new Date("2027-01-12T08:00:00Z");
    expect(plain(formatSessionDates(start, new Date("2027-01-12T16:00:00Z")))).toBe(
      "le mardi 12 janvier 2027, de 9 h à 17 h",
    );
    expect(plain(formatSessionDates(start, new Date("2027-01-13T16:00:00Z")))).toBe(
      "du mardi 12 janvier 2027 à 9 h au mercredi 13 janvier 2027 à 17 h",
    );
  });
});

describe("reservation rules", () => {
  it("allows only the documented transitions", () => {
    expect(canMove("held", "confirmed")).toBe(true);
    expect(canMove("waitlisted", "offered")).toBe(true);
    // Nobody jumps from the waitlist to a paid seat, and nothing comes back to life.
    expect(canMove("waitlisted", "confirmed")).toBe(false);
    expect(canMove("expired", "confirmed")).toBe(false);
    expect(canMove("released", "held")).toBe(false);
  });

  it("never keeps a seat beyond the start of the session", () => {
    const now = new Date("2027-01-11T12:00:00Z");
    const soon = new Date("2027-01-12T08:00:00Z");
    expect(pendingUntil(HOLD_MS, soon, now)).toEqual(soon);
    expect(pendingUntil(HOLD_MS, new Date("2027-02-12T08:00:00Z"), now)).toEqual(
      new Date("2027-01-12T12:00:00Z"),
    );
  });
});
