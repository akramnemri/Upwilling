import { getPayloadClient } from "../../../../../../lib/payload-client";
import { currentUser } from "../../../../../../modules/core/server";
import { requireMembershipSite, serveReceipt } from "../../../../../../modules/membership/server";

type Context = Readonly<{ params: Promise<{ id: string }> }>;

/** Downloads one's own membership receipt (Task 5.5 PR B). Anybody else's, or none: 404. */
export async function GET(_request: Request, { params }: Context): Promise<Response> {
  await requireMembershipSite();
  const payload = await getPayloadClient();
  return serveReceipt(payload, (await params).id, await currentUser(payload));
}
