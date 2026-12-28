import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import { getLogger } from "../../../lib/logger";
import { getPayloadSettings } from "../../../lib/payload-settings";
import { parseDocumentId, PDF_MIME_TYPE } from "../definitions";
import { findPublicDocumentFile } from "../services/documents";

// One answer for « does not exist » and « is private »: nobody learns that a private document exists.
const notFound = () =>
  new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });

/**
 * The file of a public document, checked in the database on every request. Nothing keeps a copy: no browser or CDN
 * cache (Cloudflare caches `.pdf` files unless told not to), no copy at a search engine.
 */
export async function serveDocument(rawId: string, method: "GET" | "HEAD"): Promise<Response> {
  const id = parseDocumentId(rawId);
  const filename = id === null ? null : await findPublicDocumentFile(id);
  // Payload already refuses such names; the check costs nothing and the folder also holds private files.
  if (filename === null || filename !== path.basename(filename)) {
    return notFound();
  }
  const filePath = path.join(getPayloadSettings().documentsDir, filename);
  const size = await stat(filePath).then(
    (stats) => stats.size,
    () => null,
  );
  if (size === null) {
    getLogger().error({ documentId: id }, "the file of a public document is missing");
    return notFound();
  }
  const body =
    method === "HEAD" ? null : (Readable.toWeb(createReadStream(filePath)) as ReadableStream);
  return new Response(body, {
    headers: {
      "Content-Type": PDF_MIME_TYPE,
      "Content-Length": String(size),
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, noarchive",
    },
  });
}
