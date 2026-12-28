import { notFound } from "next/navigation";

import { redirectOrNotFound, requestedSite } from "../../../modules/content/server";

/**
 * Addresses with several parts that no other route answers (Task 5.2): pages have one part only, so there is
 * nothing here but the redirects of a former site (`/blog/ancien-article`).
 */
export default async function OldAddressPage({ params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const site = await requestedSite();
  if (site === null) {
    notFound();
  }
  return redirectOrNotFound(site.target.tenant, `/${path.join("/")}`);
}
