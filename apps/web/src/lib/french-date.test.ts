import { describe, expect, it } from "vitest";

import { withFirstOfMonth } from "./french-date";

describe("first day of a month in French", () => {
  it.each([
    ["1 mars 2027", "1er mars 2027"],
    ["lundi 1 février 2027", "lundi 1er février 2027"],
    ["1 mai 2027 à 11:01", "1er mai 2027 à 11:01"],
    ["11 mars 2027", "11 mars 2027"],
    ["31 mars 2027", "31 mars 2027"],
    ["2 mars 2021 à 01:00", "2 mars 2021 à 01:00"],
  ])("%s -> %s", (text, expected) => {
    expect(withFirstOfMonth(text)).toBe(expected);
  });
});
