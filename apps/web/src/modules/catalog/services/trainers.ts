import { getPayloadClient } from "../../../lib/payload-client";
import type { TrainerProfile } from "../../../payload-types";
import type { TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import { isSlug } from "../slug";
import type { TrainerSummary } from "./trainer-summary";
import { findPublishedTrainingsOfTrainer, type TrainingCard } from "./trainings";

/** Published trainer profiles (Task 6.1; AC-22), read as a visitor and reduced to the public fields below. */
export type TrainerDetail = TrainerSummary & {
  readonly expertise: readonly string[];
  readonly bio: TrainerProfile["bio"];
  readonly trainings: readonly TrainingCard[];
};

export async function findPublishedTrainerSlugs(tenant: TenantSlug): Promise<string[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "trainer-profiles",
    where: { tenant: { equals: tenantId } },
    select: { slug: true },
    draft: false,
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  return result.docs.map((trainer) => trainer.slug);
}

export async function findPublishedTrainer(
  tenant: TenantSlug,
  slug: string,
): Promise<TrainerDetail | null> {
  if (!isSlug(slug)) {
    return null;
  }
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "trainer-profiles",
    where: { and: [{ tenant: { equals: tenantId } }, { slug: { equals: slug } }] },
    draft: false,
    depth: 0,
    limit: 1,
    overrideAccess: false,
  });
  const trainer = result.docs[0];
  if (trainer === undefined) {
    return null;
  }
  return {
    slug: trainer.slug,
    name: trainer.name,
    headline: trainer.headline,
    expertise: trainer.expertise ?? [],
    bio: trainer.bio,
    trainings: await findPublishedTrainingsOfTrainer(tenant, trainer.id),
  };
}
