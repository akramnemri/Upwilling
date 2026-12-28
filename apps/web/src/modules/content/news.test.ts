import { describe, expect, it } from "vitest";

import { formatNewsDate, isNewsSlug, newsHref, parseNewsPage } from "./news";

describe("news addresses", () => {
  it("reads the page number, and refuses anything else", () => {
    expect(parseNewsPage(undefined)).toBe(1);
    expect(parseNewsPage("12")).toBe(12);
    for (const value of ["", "0", "01", "-1", "1.5", "abc", "12345", ["1", "2"]]) {
      expect(parseNewsPage(value)).toBeNull();
    }
  });

  it("gives each page one address", () => {
    expect(newsHref(1)).toBe("/actualites");
    expect(newsHref(3)).toBe("/actualites?page=3");
  });

  it("accepts lowercase addresses short enough to be refreshed", () => {
    expect(isNewsSlug("assemblee-generale-2027")).toBe(true);
    for (const value of ["", "Majuscule", "é", "a--b", "-a", "a/b", "a".repeat(101), undefined]) {
      expect(isNewsSlug(value)).toBe(false);
    }
  });
});

describe("news dates", () => {
  it("shows the day in France, whatever the server's time zone", () => {
    // 23:30 UTC is already the next day in Paris.
    expect(formatNewsDate("2027-03-11T23:30:00.000Z")).toEqual({
      date: "12 mars 2027",
      dateTime: "2027-03-12",
    });
  });
});
