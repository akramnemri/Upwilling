import { readFile } from "node:fs/promises";
import path from "node:path";

import { getPayloadClient } from "../../../../../lib/payload-client";
import { currentUser, requireSite } from "../../../../../modules/core/server";

/** Private download (Essai 5 spike): access checked on each request. Task 8.2 answers with a signed R2 URL. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const missing = new Response("Fichier introuvable.", { status: 404 });
  if ((await requireSite()) !== "upwilling") {
    return missing;
  }
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  const id = Number((await params).id);
  if (user === null || !Number.isSafeInteger(id)) {
    return missing;
  }
  const file = await payload.findByID({
    collection: "course-files",
    id,
    depth: 0,
    user,
    overrideAccess: false,
    disableErrors: true,
  });
  const folder = payload.collections["course-files"].config.upload.staticDir;
  if (!file?.filename || folder === undefined) {
    return missing;
  }
  // The name comes from Payload's sanitised upload; basename keeps the read inside the folder regardless.
  const name = path.basename(file.filename);
  const body = await readFile(path.join(folder, name));
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
