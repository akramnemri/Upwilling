import type { Payload, TypedUser } from "payload";

import { privateFileNotFound, sendPrivateFile } from "../../../lib/http/private-file";
import { getPayloadSettings } from "../../../lib/payload-settings";
import { COURSE_FILE_TYPES, COURSE_IMAGE_TYPES } from "../definitions";
import { findFollowedFile } from "../services/followed-content";

const isOneOf = (types: readonly string[], type: string) => types.includes(type);

/** A file of a course, checked at every request: images show in the lesson, the rest is downloaded (Task 8.2). */
export async function serveCourseFile(
  payload: Payload,
  user: TypedUser | null,
  rawId: string,
  method: "GET" | "HEAD",
): Promise<Response> {
  const file = user === null ? null : await findFollowedFile(payload, user, rawId);
  const type = file?.mimeType ?? "";
  if (!file?.filename || !isOneOf(COURSE_FILE_TYPES, type)) {
    return privateFileNotFound();
  }
  return sendPrivateFile({
    directory: getPayloadSettings().courseFilesDir,
    filename: file.filename,
    contentType: type,
    disposition: isOneOf(COURSE_IMAGE_TYPES, type) ? "inline" : "attachment",
    method,
  });
}
