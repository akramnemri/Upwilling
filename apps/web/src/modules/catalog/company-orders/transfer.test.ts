import { describe, expect, it } from "vitest";

import { parsePurchaseOrderNumber } from "./validation";
import {
  addDays,
  parseEuros,
  releaseMoment,
  transferReminder,
  transferSchedule,
  type TransferSchedule,
} from "./transfer";

const at = (day: string, time = "09:00"): Date => new Date(`${day}T${time}:00Z`);
const NOW = at("2027-01-04");

describe("transferSchedule (Task 7.3)", () => {
  it.each<[string, string, number, TransferSchedule | null]>([
    [
      "a far session: the payment terms",
      "2027-06-01",
      30,
      { dueOn: "2027-02-03", heldUntil: "2027-02-10" },
    ],
    [
      "a nearer one: five days before it",
      "2027-02-01",
      30,
      { dueOn: "2027-01-27", heldUntil: "2027-01-30" },
    ],
    [
      "the grace stops two days before it",
      "2027-02-10",
      30,
      { dueOn: "2027-02-03", heldUntil: "2027-02-08" },
    ],
    ["just enough time", "2027-01-14", 30, { dueOn: "2027-01-09", heldUntil: "2027-01-12" }],
    ["one day too few", "2027-01-13", 30, null],
    ["tomorrow", "2027-01-05", 30, null],
    [
      "terms shorter than the least delay",
      "2027-06-01",
      2,
      { dueOn: "2027-01-06", heldUntil: "2027-01-13" },
    ],
  ])("%s", (_name, start, terms, expected) => {
    expect(transferSchedule(NOW, at(start), terms)).toEqual(expected);
  });

  it("counts days in France, whatever the hour and the change of clocks", () => {
    // Already January 5th in Paris.
    expect(transferSchedule(at("2027-01-04", "23:30"), at("2027-06-01"), 30)?.dueOn).toBe(
      "2027-02-04",
    );
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
    expect(addDays("2027-10-31", 1)).toBe("2027-11-01");
  });

  it("always frees the seats after the due day and before the session", () => {
    for (let days = 0; days < 120; days += 1) {
      const start = new Date(at("2027-01-04", "05:00").getTime() + days * 86_400_000);
      for (const terms of [1, 5, 30, 60]) {
        const schedule = transferSchedule(NOW, start, terms);
        if (schedule !== null) {
          expect(schedule.dueOn < schedule.heldUntil).toBe(true);
          expect(releaseMoment(schedule).getTime()).toBeLessThan(start.getTime());
        }
      }
    }
  });
});

describe("transferReminder", () => {
  const order = {
    dueOn: "2027-02-03",
    orderedOn: "2027-01-04",
    remindedDueSoon: false,
    remindedLate: false,
  };
  it.each([
    ["too early", {}, "2027-01-30", null],
    ["three days before", {}, "2027-01-31", "dueSoon"],
    ["on the due day, after an outage", {}, "2027-02-03", "dueSoon"],
    ["sent already", { remindedDueSoon: true }, "2027-02-03", null],
    ["ordered two days before the due day", { orderedOn: "2027-02-01" }, "2027-02-02", null],
    ["the day after", { remindedDueSoon: true }, "2027-02-04", "late"],
    ["late, the first one never left", {}, "2027-02-04", "late"],
    ["late and sent already", { remindedLate: true }, "2027-02-05", null],
  ])("%s", (_name, changes, today, expected) => {
    expect(transferReminder({ ...order, ...changes }, today)).toBe(expected);
  });
});

describe("what people type", () => {
  it.each([
    ["1350", 135_000],
    ["1 350,00 €", 135_000],
    ["1\u202f350,5", 135_050],
    ["1350.05", 135_005],
    ["0,10", 10],
    ["1.350,00", null],
    ["-5", null],
    ["12,345", null],
    ["", null],
    ["mille", null],
  ])("%j euros", (typed, cents) => {
    expect(parseEuros(typed)).toBe(cents);
  });

  it("a purchase order number is optional, on one line, short, and ignored with a card", () => {
    const parse = (purchaseOrderNumber: string, method: "card" | "transfer" = "transfer") =>
      parsePurchaseOrderNumber({ method, purchaseOrderNumber });
    expect(parse("  BC 2027-15 ")).toEqual({ ok: true, number: "BC 2027-15" });
    expect(parse("  ")).toEqual({ ok: true, number: null });
    expect(parse("x".repeat(50))).toMatchObject({ ok: true });
    expect(parse("x".repeat(51))).toMatchObject({ ok: false });
    expect(parse("x".repeat(51), "card")).toEqual({ ok: true, number: null });
  });
});
