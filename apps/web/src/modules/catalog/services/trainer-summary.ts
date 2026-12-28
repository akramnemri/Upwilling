import { getPayloadClient } from "../../../lib/payload-client";
import type { TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";

/** What a training page shows of its trainer. */
export type TrainerSummary = {
  readonly slug: string;
  readonly name: string;
  readonly headline: string;
};

/** Read as a visitor: null while the profile is a draft, so the name stays private until it is published. */
export async function findTrainerSummary(
  tenant: TenantSlug,
  id: number,
): Promise<TrainerSummary | null> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "trainer-profiles",
    where: { and: [{ tenant: { equals: tenantId } }, { id: { equals: id } }] },
    select: { slug: true, name: true, headline: true },
    draft: false,
    depth: 0,
    limit: 1,
    overrideAccess: false,
  });
  const trainer = result.docs[0];
  return trainer === undefined
    ? null
    : { slug: trainer.slug, name: trainer.name, headline: trainer.headline };
}
