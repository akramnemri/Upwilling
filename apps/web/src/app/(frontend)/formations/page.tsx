import {
  Alert,
  ButtonLink,
  Container,
  EmptyState,
  Heading,
  Section,
  Stack,
  Text,
} from "@upwilling/design-system/react";
import { SearchX } from "lucide-react";
import type { Metadata } from "next";

import {
  CATALOG_PATH,
  catalogHref,
  hasFilters,
  parseCatalogQuery,
  type CatalogQuery,
  type SearchParams,
} from "../../../modules/catalog";
import { getCatalogPage, requireCatalogSite } from "../../../modules/catalog/server";
import { buildRouteMetadata } from "../../../modules/content";
import { requestedSite } from "../../../modules/content/server";
import { CatalogFiltersForm } from "./catalog-filters";
import { CatalogShell } from "./catalog-shell";
import { TrainingGrid } from "./training-grid";

// Rendered per request (Host header, filters) from cached data, like the CMS pages. No loading.tsx on purpose: it
// would stream the page, and a refused host would then answer 200 instead of 404.

type Props = Readonly<{ searchParams: Promise<SearchParams> }>;

const TITLE = "Nos formations";

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  await requireCatalogSite();
  const site = await requestedSite();
  if (site === null) {
    return {};
  }
  const { filters, page } = parseCatalogQuery(await searchParams);
  return buildRouteMetadata(site, {
    title: page > 1 ? `${TITLE} (page ${page})` : TITLE,
    description: "Le catalogue des formations UpWilling, par thème, niveau et format.",
    // Several addresses can show the same results (empty or unknown parameters): this is the one to keep.
    path: catalogHref(filters, page),
  });
}

/** The academy's catalogue (Task 6.1; AC-01): filters and page in the address, usable without JavaScript. */
export default async function CatalogPage({ searchParams }: Props) {
  const tenant = await requireCatalogSite();
  const query = parseCatalogQuery(await searchParams);
  const { trainings, total, totalPages } = await getCatalogPage(tenant, query);

  return (
    <CatalogShell tenant={tenant} current="Formations">
      <Section spacing="sm" aria-labelledby="titre-catalogue">
        <Container>
          <Stack gap="8">
            <Stack gap="3">
              <Heading level={1} id="titre-catalogue" size="5xl">
                {TITLE}
              </Heading>
              <Text size="lg" tone="muted">
                Choisissez un thème, un niveau ou un format pour trouver votre formation.
              </Text>
            </Stack>
            {query.hasIgnoredValues && (
              <Alert tone="warning" title="Adresse incomplète ou modifiée">
                Une partie des filtres de cette adresse n’est pas reconnue et a été ignorée.
              </Alert>
            )}
            <CatalogFiltersForm filters={query.filters} />
            {trainings.length === 0 && <NoTraining query={query} total={total} />}
          </Stack>
        </Container>
      </Section>
      {trainings.length > 0 && (
        <>
          <TrainingGrid
            title={total === 1 ? "1 formation" : `${total} formations`}
            {...(totalPages > 1 ? { lead: `Page ${query.page} sur ${totalPages}` } : {})}
            trainings={trainings}
          />
          <Pagination query={query} totalPages={totalPages} />
        </>
      )}
    </CatalogShell>
  );
}

/** Nothing to show, for one of three reasons: past the last page, no match, or nothing published yet. */
function NoTraining({ query, total }: Readonly<{ query: CatalogQuery; total: number }>) {
  if (total > 0) {
    return (
      <EmptyState
        icon={SearchX}
        titleLevel={2}
        title="Cette page du catalogue n’existe pas"
        description="Le catalogue compte moins de pages."
        action={
          <ButtonLink href={catalogHref(query.filters)}>Revenir à la première page</ButtonLink>
        }
      />
    );
  }
  if (hasFilters(query.filters)) {
    return (
      <EmptyState
        icon={SearchX}
        titleLevel={2}
        title="Aucune formation ne correspond à ces filtres"
        description="Essayez avec moins de filtres, ou parcourez tout le catalogue."
        action={<ButtonLink href={CATALOG_PATH}>Voir toutes les formations</ButtonLink>}
      />
    );
  }
  return (
    <EmptyState
      titleLevel={2}
      title="Aucune formation pour le moment"
      description="Le catalogue est en préparation."
    />
  );
}

function Pagination({ query, totalPages }: Readonly<{ query: CatalogQuery; totalPages: number }>) {
  if (totalPages <= 1) {
    return null;
  }
  const { filters, page } = query;
  return (
    <Section as="div" spacing="sm">
      <Container as="nav" aria-label="Pages du catalogue">
        <Stack direction="row" gap="4" align="center" justify="center" wrap>
          {page > 1 && (
            <ButtonLink href={catalogHref(filters, page - 1)} variant="secondary">
              Page précédente
            </ButtonLink>
          )}
          <Text as="span" aria-current="page">
            Page {page} sur {totalPages}
          </Text>
          {page < totalPages && (
            <ButtonLink href={catalogHref(filters, page + 1)} variant="secondary">
              Page suivante
            </ButtonLink>
          )}
        </Stack>
      </Container>
    </Section>
  );
}
