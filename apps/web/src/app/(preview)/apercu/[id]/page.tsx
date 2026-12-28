import { notFound } from "next/navigation";

import { getEnv } from "../../../../lib/env";
import { SiteFrame } from "../../../../modules/content";
import { findSiteFrame, PageContent, PreviewRefresh } from "../../../../modules/content/server";
import { adminUrl } from "../../../../modules/core/server";
import { requestedPreview } from "../../preview-request";

/** The latest draft of a page as the site would show it, opened from the admin (Task 5.1). */
export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const preview = await requestedPreview((await params).id);
  if (preview === null) {
    notFound();
  }
  // Not the sites' cached copy: nothing refreshes a cache in the admin's container.
  const { chrome } = await findSiteFrame(preview.site);
  return (
    <>
      <PreviewRefresh adminOrigin={adminUrl(getEnv())} />
      <SiteFrame tenant={preview.site} chrome={chrome}>
        <PageContent page={preview.page} />
      </SiteFrame>
    </>
  );
}
