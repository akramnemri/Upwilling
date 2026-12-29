import { describe, expect, it } from "vitest";

import { reviewEmail } from "../tasks/review-email";
import { formatReviewDate, reviewStateOf } from "./definitions";

describe("reviewStateOf", () => {
  it("follows the last step", () => {
    expect(reviewStateOf(undefined, false)).toBe("draft");
    expect(reviewStateOf("resumed", true)).toBe("draft");
    expect(reviewStateOf("submitted", true)).toBe("submitted");
    expect(reviewStateOf("changesRequested", false)).toBe("changesRequested");
    expect(reviewStateOf("published", true)).toBe("published");
  });

  it("a course taken offline is a draft", () => {
    expect(reviewStateOf("published", false)).toBe("draft");
  });
});

it("dates are shown in French, at the time of Paris", () => {
  expect(formatReviewDate("2026-12-29T23:30:00.000Z")).toMatch(/^30 décembre 2026.*00:30$/);
});

it("the reason of a request for changes keeps its lines", () => {
  const { intro } = reviewEmail("changesRequested", {
    siteName: "Académie",
    course: "Exemple",
    message: "Premier point\n\nSecond point",
    url: "https://admin.example.test/admin",
  });
  expect(intro.slice(1)).toEqual(["Premier point", "Second point"]);
});
