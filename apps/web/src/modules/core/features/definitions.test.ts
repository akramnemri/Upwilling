import { describe, expect, it } from "vitest";

import { FEATURE_COPY, FEATURE_DEFAULTS, featuresFromSettings, SITE_FEATURES } from "./definitions";

/** Off unless explicitly on. A new switch of that kind joins this list; every other one is on by default. */
const OFF_BY_DEFAULT = [
  "audienceMeasurement",
  "membership",
  "donations",
  "companyOrders",
  "bankTransfers",
  "onlineCourses",
];

describe("featuresFromSettings (Tasks 3.5c, 5.8a)", () => {
  it("declares which switches are off by default", () => {
    expect(SITE_FEATURES.filter((feature) => !FEATURE_DEFAULTS[feature])).toEqual(OFF_BY_DEFAULT);
  });

  it("gives every switch its default when nobody chose", () => {
    for (const stored of [undefined, null, {}]) {
      expect(featuresFromSettings(stored)).toEqual(FEATURE_DEFAULTS);
    }
    const nulls = Object.fromEntries(SITE_FEATURES.map((feature) => [feature, null]));
    expect(featuresFromSettings(nulls)).toEqual(FEATURE_DEFAULTS);
  });

  it.each(SITE_FEATURES)(
    "%s follows an explicit true or false, and changes no other switch",
    (feature) => {
      for (const value of [true, false]) {
        expect(featuresFromSettings({ [feature]: value })).toEqual({
          ...FEATURE_DEFAULTS,
          [feature]: value,
        });
      }
    },
  );

  it("has a French label for every switch, and a message where visitors notice", () => {
    for (const feature of SITE_FEATURES) {
      const copy = FEATURE_COPY[feature];
      expect(copy.label).not.toBe("");
      if ("offMessage" in copy) {
        expect(copy.offMessage).toMatch(/momentanément/);
      } else {
        expect(copy.help).not.toBe("");
      }
    }
  });
});
