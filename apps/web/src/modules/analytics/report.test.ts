import { describe, expect, it } from "vitest";

import { formatMonth, MAX_LINES, reportMonths, roundViews, toReportTable } from "./report";

describe("roundViews", () => {
  it.each([
    [1, null],
    [9, null],
    [10, 10],
    [14, 10],
    [15, 20],
    [1234, 1230],
  ])("%i is shown as %s", (views, shown) => {
    expect(roundViews(views)).toBe(shown);
  });
});

describe("toReportTable", () => {
  it("adds up what is shown, so a small line cannot be found by subtraction", () => {
    const table = (small: number) =>
      toReportTable([
        { name: "/petite", views: small },
        { name: "/contact", views: 14 },
        { name: "/", views: 26 },
      ]);
    expect(table(1)).toEqual({
      lines: [
        { name: "/", views: 30 },
        { name: "/contact", views: 10 },
        { name: "/petite", views: null },
      ],
      total: 40,
      hidden: 0,
    });
    // Whatever the small number is, the page is the same.
    expect(table(9)).toEqual(table(1));
  });

  it("orders equal lines by name, not by the real number", () => {
    const names = (a: number, b: number) =>
      toReportTable([
        { name: "/b", views: b },
        { name: "/a", views: a },
      ]).lines.map(({ name }) => name);
    expect(names(11, 14)).toEqual(["/a", "/b"]);
    expect(names(2, 8)).toEqual(["/a", "/b"]);
  });

  it("shows a limited number of lines, says how many are left out, and totals the shown ones", () => {
    const table = toReportTable(
      Array.from({ length: MAX_LINES + 5 }, (_, index) => ({
        name: `site-${index}.fr`,
        views: 10,
      })),
    );
    expect(table.lines).toHaveLength(MAX_LINES);
    expect(table).toMatchObject({ hidden: 5, total: MAX_LINES * 10 });
  });

  it("is empty when nothing was counted", () => {
    expect(toReportTable([])).toEqual({ lines: [], total: 0, hidden: 0 });
  });
});

describe("reportMonths", () => {
  it("offers this month in Paris and the twelve before", () => {
    // Already June in Paris; the 31st must not skip a short month either.
    const months = reportMonths(new Date("2027-05-31T22:30:00Z"));
    expect(months).toHaveLength(13);
    expect(months[0]).toBe("2027-06");
    expect(months.at(-1)).toBe("2026-06");
    expect(reportMonths(new Date("2027-03-31T10:00:00Z")).slice(0, 3)).toEqual([
      "2027-03",
      "2027-02",
      "2027-01",
    ]);
    expect(formatMonth("2027-06")).toBe("juin 2027");
  });
});
