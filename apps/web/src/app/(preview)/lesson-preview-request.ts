import { headers } from "next/headers";

import { getEnv } from "../../lib/env";
import { getPayloadClient } from "../../lib/payload-client";
import { resolveHost } from "../../modules/core";
import { currentUser } from "../../modules/core/server";
import { findLessonPreview, type LessonPreview } from "../../modules/lms/server";

/** The lesson to preview, for the person logged in on the admin host; null for anyone and anywhere else (Task 8.1). */
export async function requestedLessonPreview(id: string): Promise<LessonPreview | null> {
  // The proxy already refuses previews on the sites' hosts; checked again so this route is safe on its own.
  const target = resolveHost((await headers()).get("host"), getEnv().DEPLOY_ENV);
  if (target?.kind !== "admin") {
    return null;
  }
  return findLessonPreview(await currentUser(await getPayloadClient()), id);
}
