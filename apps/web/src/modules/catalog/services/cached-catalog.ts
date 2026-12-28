import { unstable_cache } from "next/cache";

import { cacheTag, WHOLE_COLLECTION, type TenantSlug } from "../../core";
import { CATALOG_PATH, TRAINERS_PATH, type CatalogQuery } from "../catalog-query";
import { CATALOG_SITE } from "../definitions";
import { isSlug } from "../slug";
import { findPublishedTrainer, findPublishedTrainerSlugs, type TrainerDetail } from "./trainers";
import {
  countPublishedTrainings,
  findPublishedTraining,
  findPublishedTrainings,
  findPublishedTrainingSlugs,
  findTrainingChoices,
  TRAININGS_PER_PAGE,
  type TrainingCard,
  type TrainingChoice,
  type TrainingDetail,
} from "./trainings";

/**
 * Cached reads of the catalogue for the web container: same mechanism, same hourly safety net as the pages
 * (content `cached-pages.ts`, Task 3.5b). What a visitor types never reaches the cache unchecked: filters come from
 * a closed list, and an unknown page number or address is answered from the cached count or list.
 */
const CATALOG_TTL_SECONDS = 3600;

const allTrainings = (tenant: TenantSlug) => cacheTag(tenant, "trainings", WHOLE_COLLECTION);
const allTrainers = (tenant: TenantSlug) => cacheTag(tenant, "trainer-profiles", WHOLE_COLLECTION);

function cached<Result>(
  read: () => Promise<Result>,
  key: readonly string[],
  tags: string[],
): Promise<Result> {
  return unstable_cache(read, [...key], { tags, revalidate: CATALOG_TTL_SECONDS })();
}

const trainingSlugs = (tenant: TenantSlug) =>
  cached(
    () => findPublishedTrainingSlugs(tenant),
    ["catalog:training-slugs", tenant],
    [allTrainings(tenant)],
  );

const trainerSlugs = (tenant: TenantSlug) =>
  cached(
    () => findPublishedTrainerSlugs(tenant),
    ["catalog:trainer-slugs", tenant],
    [allTrainers(tenant)],
  );

/** Every address of the catalogue, for the site's sitemap (Task 5.2); none on a site without a catalogue. */
export async function listCatalogPaths(tenant: TenantSlug): Promise<string[]> {
  if (tenant !== CATALOG_SITE) {
    return [];
  }
  const [trainings, trainers] = await Promise.all([trainingSlugs(tenant), trainerSlugs(tenant)]);
  return [
    CATALOG_PATH,
    ...trainings.map((slug) => `${CATALOG_PATH}/${slug}`),
    ...trainers.map((slug) => `${TRAINERS_PATH}/${slug}`),
  ];
}

export type CatalogPage = {
  readonly trainings: readonly TrainingCard[];
  readonly total: number;
  readonly totalPages: number;
};

export async function getCatalogPage(
  tenant: TenantSlug,
  { filters, page }: Pick<CatalogQuery, "filters" | "page">,
): Promise<CatalogPage> {
  const filterKey = [filters.theme ?? "", filters.level ?? "", filters.format ?? ""];
  const total = await cached(
    () => countPublishedTrainings(tenant, filters),
    ["catalog:count", tenant, ...filterKey],
    [allTrainings(tenant)],
  );
  const totalPages = Math.ceil(total / TRAININGS_PER_PAGE);
  if (page > totalPages) {
    return { trainings: [], total, totalPages };
  }
  const trainings = await cached(
    () => findPublishedTrainings(tenant, filters, page),
    ["catalog:page", tenant, ...filterKey, String(page)],
    [allTrainings(tenant)],
  );
  return { trainings, total, totalPages };
}

export function getTrainingChoices(tenant: TenantSlug): Promise<TrainingChoice[]> {
  return cached(
    () => findTrainingChoices(tenant),
    ["catalog:training-choices", tenant],
    [allTrainings(tenant)],
  );
}

export async function getPublishedTraining(
  tenant: TenantSlug,
  slug: string,
): Promise<TrainingDetail | null> {
  if (!isSlug(slug)) {
    return null;
  }
  const slugs = await trainingSlugs(tenant);
  if (!slugs.includes(slug)) {
    return null;
  }
  return cached(
    () => findPublishedTraining(tenant, slug),
    ["catalog:training", tenant, slug],
    // The page names its trainer: publishing or withdrawing any profile refreshes it.
    [cacheTag(tenant, "trainings", slug), allTrainers(tenant)],
  );
}

export async function getPublishedTrainer(
  tenant: TenantSlug,
  slug: string,
): Promise<TrainerDetail | null> {
  if (!isSlug(slug)) {
    return null;
  }
  const slugs = await trainerSlugs(tenant);
  if (!slugs.includes(slug)) {
    return null;
  }
  return cached(
    () => findPublishedTrainer(tenant, slug),
    ["catalog:trainer", tenant, slug],
    // The page lists the trainer's trainings.
    [cacheTag(tenant, "trainer-profiles", slug), allTrainings(tenant)],
  );
}
