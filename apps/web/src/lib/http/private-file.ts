import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import { getLogger } from "../logger";

/** One answer for « does not exist » and « not for you »: nobody learns that a private file exists. */
export const privateFileNotFound = (): Response =>
  new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });

/**
 * Sends a file the caller just checked the access to (ADR-029, ADR-035). Nothing keeps a copy: no browser or CDN cache
 * (Cloudflare caches `.pdf` files unless told not to), no copy at a search engine.
 */
export async function sendPrivateFile({
  directory,
  filename,
  contentType,
  disposition,
  method,
}: {
  directory: string;
  filename: string;
  contentType: string;
  disposition: "inline" | "attachment";
  method: "GET" | "HEAD";
}): Promise<Response> {
  // Payload already refuses such names; the check costs nothing and the folder also holds private files.
  if (filename !== path.basename(filename)) {
    return privateFileNotFound();
  }
  const filePath = path.join(directory, filename);
  const size = await stat(filePath).then(
    (stats) => stats.size,
    () => null,
  );
  if (size === null) {
    getLogger().error({ operation: "files.send" }, "a stored file is missing from its folder");
    return privateFileNotFound();
  }
  const body =
    method === "HEAD" ? null : (Readable.toWeb(createReadStream(filePath)) as ReadableStream);
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(size),
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, noarchive",
    },
  });
}
