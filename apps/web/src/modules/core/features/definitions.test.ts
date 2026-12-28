import { describe, expect, it } from "vitest";

import { ALL_FEATURES_ON, FEATURE_COPY, featuresFromSettings, SITE_FEATURES } from "./definitions";

describe("featuresFromSettings (Task 3.5c)", () => {
  it("keeps every feature on when the settings are missing (fail-open)", () => {
    expect(featuresFromSettings(undefined)).toEqual(ALL_FEATURES_ON);
    expect(featuresFromSettings(null)).toEqual(ALL_FEATURES_ON);
    expect(featuresFromSettings({})).toEqual(ALL_FEATURES_ON);
    expect(featuresFromSettings({ signUp: null, demoSection: null, forms: null })).toEqual(
      ALL_FEATURES_ON,
    );
  });

  it("turns a feature off only when it is explicitly false", () => {
    expect(featuresFromSettings({ signUp: false, demoSection: true })).toEqual({
      signUp: false,
      demoSection: true,
      forms: true,
      seatBooking: true,
    });
    expect(featuresFromSettings({ demoSection: false, forms: false })).toEqual({
      signUp: true,
      demoSection: false,
      forms: false,
      seatBooking: true,
    });
  });

  it("has a French label and message for every switch", () => {
    for (const feature of SITE_FEATURES) {
      expect(FEATURE_COPY[feature].label).not.toBe("");
      expect(FEATURE_COPY[feature].offMessage).toMatch(/momentanément/);
    }
  });
});
