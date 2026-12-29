import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import { getLogger } from "../logger";

/** One answer for « does not exist » and « not for you »: nobody learns that a private file exists. */
export const privateFileNotFound = (): Response =>
  new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });

/** Nothing keeps a copy: no browser or CDN cache, no copy at a search engine. */
const NO_COPY = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, noarchive",
} as const;

/** A PDF kept in the database, base64 (receipts, invoices), that the caller just checked the access to. */
export function sendStoredPdf(base64: string, filename: string): Response {
  const file = Buffer.from(base64, "base64");
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(file.length),
      "Content-Disposition": `inline; filename="${filename}"`,
      ...NO_COPY,
    },
  });
}

const MAX_ID = 2_147_483_647;

/** A record's number as written in an address, or null. */
export function readRecordId(raw: string): number | null {
  const id = Number(raw);
  return /^[1-9]\d{0,9}$/.test(raw) && id <= MAX_ID ? id : null;
}

/**
 * Sends a file the caller just checked the access to (ADR-029, ADR-035). Cloudflare caches
 * `.pdf` files unless told not to: hence `NO_COPY`.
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
      ...NO_COPY,
    },
  });
}
