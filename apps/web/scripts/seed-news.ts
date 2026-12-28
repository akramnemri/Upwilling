/**
 * Synthetic news for local work and the e2e tests (Task 5.3): enough on the association's site for two pages, one
 * article featured, and one of each site shown on the other. Called by seed-data.ts; safe to apply again.
 */
import type { Payload } from "payload";

import { paragraphNode, richText } from "./seed-blocks-page";

type Site = "upwilling" | "careerboost";

type SeedArticle = {
  slug: string;
  title: string;
  summary: string;
  /** Day the article shows. */
  day: string;
  featured?: boolean;
  highlightOnOtherSite?: boolean;
};

export const SEED_FEATURED_NEWS: SeedArticle = {
  slug: "journee-portes-ouvertes",
  title: "Journée portes ouvertes (démonstration)",
  summary:
    "Une actualité à la une : elle reste en tête de la liste, même si d’autres sont plus récentes.",
  day: "2026-09-05",
  featured: true,
};

export const SEED_HIGHLIGHTED_NEWS: Readonly<Record<Site, SeedArticle>> = {
  upwilling: {
    slug: "nouvelle-salle-de-formation",
    title: "Une nouvelle salle de formation (démonstration)",
    summary: "Une actualité de l’académie, montrée aussi sur le site de l’association.",
    day: "2026-10-12",
    highlightOnOtherSite: true,
  },
  careerboost: {
    slug: "atelier-cv",
    title: "Atelier CV ouvert à tous (démonstration)",
    summary: "Une actualité de l’association, montrée aussi sur le site de l’académie.",
    day: "2026-11-20",
    highlightOnOtherSite: true,
  },
};

// With the two above: eleven articles, so a second page.
const OTHER_ASSOCIATION_NEWS: readonly SeedArticle[] = Array.from({ length: 9 }, (_, index) => ({
  slug: `rencontre-${index + 1}`,
  title: `Rencontre du mois n° ${index + 1} (démonstration)`,
  summary: "Une actualité synthétique, pour remplir la liste et voir la pagination.",
  day: `2026-0${index + 1}-15`,
}));

export const SEED_NEWS: Readonly<Record<Site, readonly SeedArticle[]>> = {
  upwilling: [SEED_HIGHLIGHTED_NEWS.upwilling],
  careerboost: [SEED_FEATURED_NEWS, SEED_HIGHLIGHTED_NEWS.careerboost, ...OTHER_ASSOCIATION_NEWS],
};

/** Acts as the system, like the rest of the seed. Returns whether anything was created. */
export async function seedNews(
  payload: Payload,
  tenantIds: Readonly<Record<Site, number>>,
  imageIds: Readonly<Record<Site, number>>,
): Promise<boolean> {
  let created = false;
  for (const site of ["upwilling", "careerboost"] as const) {
    const { totalDocs } = await payload.count({
      collection: "news",
      where: { tenant: { equals: tenantIds[site] } },
      overrideAccess: true,
    });
    if (totalDocs > 0) {
      continue;
    }
    for (const { day, ...article } of SEED_NEWS[site]) {
      await payload.create({
        collection: "news",
        data: {
          ...article,
          // Noon, as the admin's day picker does.
          publishedOn: `${day}T12:00:00.000Z`,
          content: richText([paragraphNode(`Texte de démonstration. ${article.summary}`)]),
          // The article shown on both sites has an image: the other site must show it too.
          ...(article.highlightOnOtherSite ? { image: imageIds[site] } : {}),
          tenant: tenantIds[site],
          _status: "published",
        },
        overrideAccess: true,
      });
    }
    created = true;
  }
  return created;
}
