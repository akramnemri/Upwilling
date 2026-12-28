import { requireDocumentsSite, serveDocument } from "../../../../modules/documents/server";

type Context = Readonly<{ params: Promise<{ id: string }> }>;

/** Downloads a public document of the association (Task 5.7). Private or unknown: 404. */
export async function GET(_request: Request, { params }: Context): Promise<Response> {
  await requireDocumentsSite();
  return serveDocument((await params).id, "GET");
}

export async function HEAD(_request: Request, { params }: Context): Promise<Response> {
  await requireDocumentsSite();
  return serveDocument((await params).id, "HEAD");
}
