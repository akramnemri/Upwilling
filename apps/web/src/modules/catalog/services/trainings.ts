import type { Where } from "payload";

import { getPayloadClient } from "../../../lib/payload-client";
import type { Training } from "../../../payload-types";
import type { TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import type { CatalogFilters } from "../catalog-query";
import type { Format, Level, Theme } from "../definitions";
import { toTrainingPrice, type TrainingPrice } from "../price";
import { isSlug } from "../slug";
import { findTrainerSummary, type TrainerSummary } from "./trainer-summary";

/**
 * Published trainings of one site (Task 6.1). The tenant is always the one resolved from the request host. Every
 * read is made as a visitor (no user, access checked), so a draft is never returned, and the result is reduced to
 * what the pages show.
 */

/** Three rows of three cards on a wide screen. */
export const TRAININGS_PER_PAGE = 9;

export type TrainingCard = {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly theme: Theme;
  readonly level: Level;
  readonly format: Format;
  readonly durationHours: number;
  readonly price: TrainingPrice;
};

export type TrainingDetail = TrainingCard & {
  readonly objectives: Training["objectives"];
  readonly programme: Training["programme"];
  readonly prerequisites: Training["prerequisites"];
  /** Null when no trainer is set, or when their public profile is not published. */
  readonly trainer: TrainerSummary | null;
};

const CARD_FIELDS = {
  slug: true,
  title: true,
  summary: true,
  theme: true,
  level: true,
  format: true,
  durationHours: true,
  onQuote: true,
  priceExclTaxCents: true,
} as const;

function toCard(doc: Pick<Training, keyof typeof CARD_FIELDS>): TrainingCard {
  return {
    slug: doc.slug,
    title: doc.title,
    summary: doc.summary,
    theme: doc.theme,
    level: doc.level,
    format: doc.format,
    durationHours: doc.durationHours,
    price: toTrainingPrice(doc),
  };
}

function matching(tenantId: number, filters: CatalogFilters): Where {
  const conditions: Where[] = [{ tenant: { equals: tenantId } }];
  for (const name of ["theme", "level", "format"] as const) {
    if (filters[name] !== null) {
      conditions.push({ [name]: { equals: filters[name] } });
    }
  }
  return { and: conditions };
}

// Two trainings may share a title: the id keeps their order, so a training is on one page only.
const CATALOG_ORDER = ["title", "id"];

/** One page of the catalogue, by title. A page past the last one is empty. */
export async function findPublishedTrainings(
  tenant: TenantSlug,
  filters: CatalogFilters,
  page: number,
): Promise<TrainingCard[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "trainings",
    where: matching(tenantId, filters),
    select: CARD_FIELDS,
    sort: CATALOG_ORDER,
    page,
    limit: TRAININGS_PER_PAGE,
    draft: false,
    depth: 0,
    overrideAccess: false,
  });
  return result.docs.map(toCard);
}

export async function countPublishedTrainings(
  tenant: TenantSlug,
  filters: CatalogFilters,
): Promise<number> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const { totalDocs } = await payload.count({
    collection: "trainings",
    where: matching(tenantId, filters),
    overrideAccess: false,
  });
  return totalDocs;
}

export type TrainingChoice = { readonly slug: string; readonly title: string };

/** Every published training by title, for a list to choose from (company requests, Task 6.3). */
export async function findTrainingChoices(tenant: TenantSlug): Promise<TrainingChoice[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "trainings",
    where: { tenant: { equals: tenantId } },
    select: { slug: true, title: true },
    sort: CATALOG_ORDER,
    draft: false,
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  return result.docs.map(({ slug, title }) => ({ slug, title }));
}

/** The id behind a published training's address, for another module to refer to it; null when there is none. */
export async function findPublishedTrainingId(
  tenant: TenantSlug,
  slug: string,
): Promise<number | null> {
  if (!isSlug(slug)) {
    return null;
  }
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const { docs } = await payload.find({
    collection: "trainings",
    where: { and: [{ tenant: { equals: tenantId } }, { slug: { equals: slug } }] },
    select: { slug: true },
    draft: false,
    depth: 0,
    limit: 1,
    overrideAccess: false,
  });
  return docs[0]?.id ?? null;
}

/** Lets the cached read refuse unknown addresses before caching anything for them (as for pages). */
export async function findPublishedTrainingSlugs(tenant: TenantSlug): Promise<string[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "trainings",
    where: { tenant: { equals: tenantId } },
    select: { slug: true },
    draft: false,
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  return result.docs.map((training) => training.slug);
}

export async function findPublishedTraining(
  tenant: TenantSlug,
  slug: string,
): Promise<TrainingDetail | null> {
  if (!isSlug(slug)) {
    return null;
  }
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "trainings",
    where: { and: [{ tenant: { equals: tenantId } }, { slug: { equals: slug } }] },
    draft: false,
    // The trainer stays an id here: their profile is read on its own, with its own publication check.
    depth: 0,
    limit: 1,
    overrideAccess: false,
  });
  const training = result.docs[0];
  if (training === undefined) {
    return null;
  }
  const trainerId = typeof training.trainer === "object" ? training.trainer?.id : training.trainer;
  return {
    ...toCard(training),
    objectives: training.objectives,
    programme: training.programme,
    prerequisites: training.prerequisites,
    trainer: trainerId === undefined ? null : await findTrainerSummary(tenant, trainerId),
  };
}

// A trainer gives a handful of trainings; the bound only keeps the query finite.
const MAX_TRAININGS_PER_TRAINER = 50;

export async function findPublishedTrainingsOfTrainer(
  tenant: TenantSlug,
  trainerId: number,
): Promise<TrainingCard[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "trainings",
    where: { and: [{ tenant: { equals: tenantId } }, { trainer: { equals: trainerId } }] },
    select: CARD_FIELDS,
    sort: CATALOG_ORDER,
    limit: MAX_TRAININGS_PER_TRAINER,
    draft: false,
    depth: 0,
    overrideAccess: false,
  });
  return result.docs.map(toCard);
}
