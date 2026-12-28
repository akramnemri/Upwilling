import { Banner } from "@payloadcms/ui";
import Link from "next/link";
import type { PayloadRequest, ServerProps } from "payload";
import { hasAutosaveEnabled } from "payload/shared";

import { mustChooseSite } from "../tenancy/missing-site";

type Props = ServerProps & {
  readonly collectionSlug?: string;
  readonly req?: PayloadRequest;
};

/**
 * Payload stores an autosaved document (a page) as soon as its creation screen opens, then moves to its address. When
 * the save is refused for lack of a site (../tenancy/missing-site.ts), Payload only logs the error and shows an empty
 * screen: this says what to do. The site menu is locked on that screen, hence the way back to the list.
 */
export function MissingSiteNotice({ collectionSlug, params, payload, req }: Props) {
  const collection = payload.config.collections.find(({ slug }) => slug === collectionSlug);
  if (
    collection === undefined ||
    req === undefined ||
    params?.segments?.[2] !== "create" ||
    !hasAutosaveEnabled(collection) ||
    !mustChooseSite(req)
  ) {
    return null;
  }
  const list = `${payload.config.routes.admin}/collections/${collection.slug}`;
  return (
    <div role="status">
      <Banner type="info">
        Aucun site n’est choisi. <Link href={list}>Revenez à la liste</Link>, choisissez un site
        dans le menu « Site », puis recommencez.
      </Banner>
    </div>
  );
}
