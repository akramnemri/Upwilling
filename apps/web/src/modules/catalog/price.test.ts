import { describe, expect, it } from "vitest";

import { formatDuration, validateDuration } from "./duration";
import { formatPrice, toTrainingPrice, validatePrice } from "./price";
import { isSlug, MAX_SLUG_LENGTH } from "./slug";

/** Intl separates thousands and the currency with non-breaking spaces. */
const plain = (text: string) => text.replace(/\s/g, " ");

describe("price rule: an amount or « sur devis », exactly one", () => {
  it("accepts an amount alone and « sur devis » alone", () => {
    expect(validatePrice(120_000, false)).toBe(true);
    expect(validatePrice(120_000, undefined)).toBe(true);
    expect(validatePrice(null, true)).toBe(true);
    expect(validatePrice(undefined, true)).toBe(true);
  });

  it("refuses both, and neither", () => {
    expect(validatePrice(120_000, true)).toMatch(/pas les deux/);
    expect(validatePrice(0, true)).toMatch(/pas les deux/);
    expect(validatePrice(null, false)).toMatch(/Indiquez un prix/);
    expect(validatePrice(undefined, undefined)).toMatch(/Indiquez un prix/);
  });

  it.each([0, -100, 99.5, Number.NaN, Number.POSITIVE_INFINITY, 10_000_001, "120000"])(
    "refuses %s as an amount in cents",
    (value) => {
      expect(validatePrice(value, false)).toMatch(/Nombre entier de centimes/);
    },
  );
});

describe("price as visitors read it", () => {
  it("shows euros excluding tax, with cents only when there are some", () => {
    expect(plain(formatPrice({ kind: "fixed", exclTaxCents: 120_000 }))).toBe("1 200 € HT");
    expect(plain(formatPrice({ kind: "fixed", exclTaxCents: 125_050 }))).toBe("1 250,50 € HT");
    expect(formatPrice({ kind: "onQuote" })).toBe("Sur devis");
  });

  it("never shows an amount from an inconsistent record", () => {
    expect(toTrainingPrice({ onQuote: true, priceExclTaxCents: 100 })).toEqual({ kind: "onQuote" });
    expect(toTrainingPrice({ onQuote: false, priceExclTaxCents: null })).toEqual({
      kind: "onQuote",
    });
    expect(toTrainingPrice({ onQuote: false, priceExclTaxCents: 100 })).toEqual({
      kind: "fixed",
      exclTaxCents: 100,
    });
  });
});

describe("duration", () => {
  it("accepts whole and half hours only", () => {
    expect([14, 3.5, 0.5].map((hours) => validateDuration(hours))).toEqual([true, true, true]);
    for (const hours of [0, -1, 1.25, Number.NaN, null, "14"]) {
      expect(validateDuration(hours)).toMatch(/Durée en heures/);
    }
  });

  it("reads as French text", () => {
    expect([14, 3.5, 1, 1.5].map(formatDuration)).toEqual([
      "14 heures",
      "3,5 heures",
      "1 heure",
      "1,5 heure",
    ]);
  });
});

describe("address of a training or trainer", () => {
  it("accepts slugs a cache tag can carry, nothing else", () => {
    expect(isSlug("linux-embarque-2")).toBe(true);
    expect(isSlug("a".repeat(MAX_SLUG_LENGTH))).toBe(true);
    for (const slug of ["", "Linux", "a--b", "-a", "../a", "é", "a".repeat(101), null]) {
      expect(isSlug(slug)).toBe(false);
    }
  });
});
