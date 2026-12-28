// Server entry of the `documents` module: what the pages call. Kept apart from index.ts (see content/server.ts).
export { requireDocumentsSite } from "./services/documents-site";
export { listPublicDocuments, type PublicDocument } from "./services/documents";
export { serveDocument } from "./server/serve-document";
