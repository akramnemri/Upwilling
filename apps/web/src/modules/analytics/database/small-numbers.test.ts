import { describe, expect, it } from "vitest";

import {
  OTHERS,
  type PayerLine,
  publishCounts,
  publishPayments,
  roundCount,
} from "./small-numbers";

const month = "2027-05-01";
const payments = (count: number, cents: number, name: string | null = "a", from = 0) =>
  Array.from({ length: count }, (_, index): PayerLine<"orders"> => ({
    month,
    name,
    payer: from + index,
    values: { orders: 1, cents },
  }));

describe("roundCount", () => {
  it("hides what is under ten, zero included, and keeps tens only", () => {
    expect([0, 1, 9, 10, 14, 15, 104].map(roundCount)).toEqual([null, null, null, 10, 10, 20, 100]);
  });
});

describe("publishCounts", () => {
  const line = (name: string | null, seen: number, done = 0) => ({
    month,
    name,
    values: { seen, done },
  });

  it("names a line from ten, and adds the small ones up under « autres »", () => {
    expect(publishCounts([line("b", 6), line("a", 12, 3), line("b", 2), line("c", 5)])).toEqual([
      { month, name: "a", values: { seen: 10, done: null } },
      { month, name: OTHERS, values: { seen: 10, done: null } },
    ]);
  });

  it("never names what has no public name, whatever its size", () => {
    expect(publishCounts([line(null, 50)])).toEqual([
      { month, name: OTHERS, values: { seen: 50, done: null } },
    ]);
  });

  it("keeps the months apart, in order", () => {
    const later = { month: "2027-06-01", name: "a", values: { seen: 9, done: 0 } };
    expect(publishCounts([later, line("a", 9)]).map((row) => [row.month, row.values.seen])).toEqual(
      [
        [month, null],
        ["2027-06-01", null],
      ],
    );
  });
});

describe("publishPayments", () => {
  it("shows ten payers, rounded to the hundred", () => {
    expect(publishPayments(payments(10, 45_050))).toEqual([
      { month, name: "a", euros: 4500, values: { orders: 10 } },
    ]);
  });

  it("counts the payers, not the orders", () => {
    const oneCompany = payments(30, 45_050).map((line) => ({ ...line, payer: 1 }));
    expect(publishPayments(oneCompany)).toEqual([
      { month, name: OTHERS, euros: null, values: { orders: null } },
    ]);
  });

  it("counts a payer of two small trainings once among the others", () => {
    const lines = [...payments(6, 10_000, "a"), ...payments(6, 10_000, "b")];
    expect(publishPayments(lines)).toEqual([
      { month, name: OTHERS, euros: null, values: { orders: null } },
    ]);
    expect(publishPayments([...payments(6, 10_000, "a"), ...payments(6, 10_000, "b", 6)])).toEqual([
      { month, name: OTHERS, euros: 1200, values: { orders: 10 } },
    ]);
  });

  it("never reaches ten thanks to erased payers", () => {
    const erased = payments(5, 1000).map((line) => ({ ...line, payer: null }));
    expect(publishPayments([...payments(9, 1000), ...erased])[0]?.euros).toBeNull();
    // From ten known ones, what the others paid counts.
    expect(publishPayments([...payments(10, 10_000), ...erased])[0]).toMatchObject({
      euros: 1100,
      values: { orders: 20 },
    });
  });

  it("hides an amount one payer makes more than half of", () => {
    const [first, ...rest] = payments(12, 1000);
    if (first === undefined) {
      throw new Error("no payment");
    }
    const big = { ...first, values: { orders: 1, cents: 500_000 } };
    expect(publishPayments([big, ...rest])).toEqual([
      { month, name: "a", euros: null, values: { orders: 10 } },
    ]);
  });
});
