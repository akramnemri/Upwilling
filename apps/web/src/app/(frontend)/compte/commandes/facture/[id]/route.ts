import { getPayloadClient } from "../../../../../../lib/payload-client";
import { requireCatalogSite } from "../../../../../../modules/catalog/server";
import { serveInvoice } from "../../../../../../modules/commerce/server";
import { currentUser } from "../../../../../../modules/core/server";

type Context = Readonly<{ params: Promise<{ id: string }> }>;

/** Downloads an invoice or a credit note of one's own order (Task 7.4). Anybody else's, or none: 404. */
export async function GET(_request: Request, { params }: Context): Promise<Response> {
  await requireCatalogSite();
  const payload = await getPayloadClient();
  return serveInvoice(payload, (await params).id, await currentUser(payload));
}
