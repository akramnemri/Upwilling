import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { Container, Section } from "@upwilling/design-system/react";

import { RefusalButton } from "../../../modules/analytics";
import {
  buildPageMetadata,
  buildRouteMetadata,
  HOME_PAGE_SLUG,
  isLegalPageSlug,
  legalTemplate,
  LegalTemplatePage,
  PRIVACY_PAGE_SLUG,
} from "../../../modules/content";
import {
  followRedirect,
  getPublishedPage,
  getSiteFrame,
  PageContent,
  requestedSite,
  SiteLayout,
} from "../../../modules/content/server";

// Rendered per request (the site comes from the Host header), from page data cached in this container and
// refreshed by the worker after each edit (Task 3.5b). No `dynamic = "force-dynamic"`: it would switch the data
// cache off (`fetchCache: "force-no-store"`).

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const site = await requestedSite();
  if (site === null) {
    return {};
  }
  const page = await getPublishedPage(site.target.tenant, slug);
  if (page !== null) {
    return buildPageMetadata(page, site);
  }
  return isLegalPageSlug(site.target.tenant, slug)
    ? buildRouteMetadata(site, {
        title: legalTemplate(slug, site.target.tenant, null).title,
        path: `/${slug}`,
        // Placeholders are not for search engines.
        indexed: false,
      })
    : {};
}

/**
 * What the requesting site has at this address (the other site's content never shows here): its published page (Task
 * 3.2), else a redirect, else the template of a legal page nobody has written yet (Tasks 5.2 and 6.4).
 */
export default async function CmsPage({ params }: { params: Params }) {
  const { slug } = await params;
  const site = await requestedSite();
  if (site === null) {
    notFound();
  }
  const { tenant } = site.target;
  const page = await getPublishedPage(tenant, slug);
  if (page !== null) {
    // The home page has one address: `/`.
    if (page.slug === HOME_PAGE_SLUG) {
      redirect("/");
    }
    return (
      <SiteLayout tenant={tenant}>
        <PageContent page={page} />
        <MeasurementChoice slug={slug} />
      </SiteLayout>
    );
  }
  await followRedirect(tenant, `/${slug}`);
  if (!isLegalPageSlug(tenant, slug)) {
    notFound();
  }
  const { legal } = await getSiteFrame(tenant);
  return (
    <SiteLayout tenant={tenant}>
      <LegalTemplatePage template={legalTemplate(slug, tenant, legal)} />
      <MeasurementChoice slug={slug} />
    </SiteLayout>
  );
}

/** On the privacy page, whoever wrote it: the button that refuses the audience measurement (Task 5.8b). */
function MeasurementChoice({ slug }: Readonly<{ slug: string }>) {
  return slug === PRIVACY_PAGE_SLUG ? (
    <Section spacing="lg" aria-labelledby="mesure-audience">
      <Container width="prose">
        <RefusalButton />
      </Container>
    </Section>
  ) : null;
}
