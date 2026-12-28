import { privateFileNotFound, sendPrivateFile } from "../../../lib/http/private-file";
import { getPayloadSettings } from "../../../lib/payload-settings";
import { parseDocumentId, PDF_MIME_TYPE } from "../definitions";
import { findPublicDocumentFile } from "../services/documents";

/** The file of a public document, checked in the database on every request. */
export async function serveDocument(rawId: string, method: "GET" | "HEAD"): Promise<Response> {
  const id = parseDocumentId(rawId);
  const filename = id === null ? null : await findPublicDocumentFile(id);
  return filename === null
    ? privateFileNotFound()
    : sendPrivateFile({
        directory: getPayloadSettings().documentsDir,
        filename,
        contentType: PDF_MIME_TYPE,
        disposition: "inline",
        method,
      });
}
