import { describe, expect, it } from "vitest";

import {
  courseFileProblem,
  courseStorageProblem,
  lessonPreviewPath,
  MAX_COURSE_FILE_BYTES,
  parseLessonId,
} from "./definitions";

describe("courseFileProblem", () => {
  it("accepts a file up to the limit, and says the limit above it", () => {
    expect(courseFileProblem({ size: MAX_COURSE_FILE_BYTES })).toBeNull();
    expect(courseFileProblem({ size: MAX_COURSE_FILE_BYTES + 1 })).toContain("8 Mo");
  });
});

describe("courseStorageProblem", () => {
  it("refuses files in production only, until the private bucket exists", () => {
    expect(courseStorageProblem("production")).not.toBeNull();
    expect(courseStorageProblem("recette")).toBeNull();
    expect(courseStorageProblem("local")).toBeNull();
  });
});

describe("the preview address", () => {
  it("exists once the lesson is saved, and gives its id back", () => {
    expect(lessonPreviewPath(undefined)).toBeNull();
    const path = lessonPreviewPath(12) ?? "";
    expect(path).toBe("/apercu/lecon/12");
    expect(parseLessonId(path.split("/").at(-1) ?? "")).toBe(12);
  });

  it("refuses anything that is not a database id", () => {
    for (const value of ["", "0", "012", "-1", "1.5", "1e3", "1 ", "9999999999", "abc"]) {
      expect(parseLessonId(value), value).toBeNull();
    }
  });
});
