import { receivePageView } from "../../../modules/analytics/server";
import { requestedSite } from "../../../modules/content/server";
import { listVisitorPaths } from "../../public-paths";

/** Page views sent by the site's own pages (Task 5.8b). The site comes from the Host header; always answers 204. */
export async function POST(request: Request): Promise<Response> {
  const site = await requestedSite();
  return receivePageView(
    request,
    site === null || site.origin === null
      ? null
      : { tenant: site.target.tenant, origin: site.origin },
    listVisitorPaths,
  );
}
