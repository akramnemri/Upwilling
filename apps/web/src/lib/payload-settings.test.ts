import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** A fresh module each time: the environment is read once per process. */
async function settingsWith(mediaDir: string, documentsDir: string) {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "postgres://app@127.0.0.1:1/none");
  vi.stubEnv("PAYLOAD_SECRET", "unit-tests-only-not-a-real-secret-000000");
  vi.stubEnv("MEDIA_DIR", mediaDir);
  vi.stubEnv("DOCUMENTS_DIR", documentsDir);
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
