import { notFound } from "next/navigation";

import { getEnv } from "../../../../lib/env";
import { SiteLayout } from "../../../../modules/content";
import { PageContent, PreviewRefresh } from "../../../../modules/content/server";
import { adminUrl } from "../../../../modules/core/server";
import { requestedPreview } from "../../preview-request";

/** The latest draft of a page as the site would show it, opened from the admin (Task 5.1). */
export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const preview = await requestedPreview((await params).id);
  if (preview === null) {
    notFound();
  }
  return (
    <>
      <PreviewRefresh adminOrigin={adminUrl(getEnv())} />
      <SiteLayout tenant={preview.site}>
        <PageContent page={preview.page} />
      </SiteLayout>
    </>
  );
}
