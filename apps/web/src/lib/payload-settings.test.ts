import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** A fresh module each time: the environment is read once per process. */
async function settingsWith(
  mediaDir: string,
  documentsDir: string,
  courseFilesDir = "course-files",
  { courseExportsDir = "", deployEnv = "local" } = {},
) {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "postgres://app@127.0.0.1:1/none");
  vi.stubEnv("PAYLOAD_SECRET", "unit-tests-only-not-a-real-secret-000000");
  vi.stubEnv("MEDIA_DIR", mediaDir);
  vi.stubEnv("DOCUMENTS_DIR", documentsDir);
  vi.stubEnv("COURSE_FILES_DIR", courseFilesDir);
  vi.stubEnv("COURSE_EXPORTS_DIR", courseExportsDir);
  vi.stubEnv("DEPLOY_ENV", deployEnv);
  if (deployEnv !== "local") {
    // Of the deployed roles, the one that asks for nothing more.
    vi.stubEnv("APP_ROLE", "migrate");
  }
  const { getPayloadSettings } = await import("./payload-settings");
  return getPayloadSettings();
}

// Every file of the media folder is public (Task 5.7, ADR-029).
describe("the documents folder", () => {
  it.each([
    ["media", "documents"],
    ["data/media", "data/documents"],
    ["media", "media-private"],
    ["media", "..documents"],
  ])("may be next to the media folder (%s, %s)", async (media, documents) => {
    await expect(settingsWith(media, documents)).resolves.toMatchObject({
      mediaDir: path.resolve(media),
      documentsDir: path.resolve(documents),
    });
  });

  it.each([
    ["media", "media"],
    ["media", "media/private"],
    ["media", "documents/../media/private"],
  ])("may not be in the media folder (%s, %s)", async (media, documents) => {
    await expect(settingsWith(media, documents)).rejects.toThrow("DOCUMENTS_DIR");
  });
});

// Private files of the academy (Task 8.1, ADR-033).
describe("the course files folder", () => {
  it("may be next to the other folders", async () => {
    await expect(settingsWith("media", "documents", "course-files")).resolves.toMatchObject({
      courseFilesDir: path.resolve("course-files"),
    });
  });

  it.each(["media", "media/courses", "documents", "documents/courses"])(
    "may not be in the media or documents folder (%s)",
    async (courseFiles) => {
      await expect(settingsWith("media", "documents", courseFiles)).rejects.toThrow(
        "COURSE_FILES_DIR",
      );
    },
  );
});

describe("the course exports folder (ADR-041)", () => {
  const exportsIn = (courseExportsDir: string, deployEnv = "local") =>
    settingsWith("media", "documents", "course-files", { courseExportsDir, deployEnv });

  it.each(["media/exports", "documents", "course-files/exports"])(
    "may not be in a folder that others read (%s)",
    async (folder) => {
      await expect(exportsIn(folder)).rejects.toThrow("COURSE_EXPORTS_DIR");
    },
  );

  it("has a default on a developer's machine only: a container's own disk does not last", async () => {
    expect((await exportsIn("")).courseExportsDir).toBe(path.resolve("course-exports"));
    expect((await exportsIn("", "recette")).courseExportsDir).toBeUndefined();
    expect((await exportsIn("exports", "recette")).courseExportsDir).toBe(path.resolve("exports"));
  });
});
