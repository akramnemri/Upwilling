import { RichText } from "@payloadcms/richtext-lexical/react";
import { Container, Heading, Section } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { getEnv } from "../../../lib/env";
import { SiteLayout } from "../../../modules/content";
import { findPublishedPage } from "../../../modules/content/server";
import { resolveHost, type TenantSlug } from "../../../modules/core";

// Rendered per request: the site comes from the Host header. Caching and revalidation come in Task 3.5.
export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;

/** The site whose host received the request, or null on any other host. */
async function currentTenant(): Promise<TenantSlug | null> {
  const target = resolveHost((await headers()).get("host"), getEnv().DEPLOY_ENV);
  return target?.kind === "site" ? target.tenant : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const tenant = await currentTenant();
  const page = tenant === null ? null : await findPublishedPage(tenant, (await params).slug);
  return page === null ? {} : { title: page.title };
}

/** A published page of the requesting site (Task 3.2); the other site's pages never show here. */
export default async function CmsPage({ params }: { params: Params }) {
  const tenant = await currentTenant();
  if (tenant === null) {
    notFound();
  }
  const page = await findPublishedPage(tenant, (await params).slug);
  if (page === null) {
    notFound();
  }

  return (
    <SiteLayout tenant={tenant}>
      <Section spacing="lg" aria-labelledby="titre-page">
        <Container width="prose" className="flex flex-col gap-6">
          <Heading level={1} id="titre-page" size="5xl">
            {page.title}
          </Heading>
          {page.content !== null && page.content !== undefined && (
            <div data-rich-text="">
              <RichText data={page.content} />
            </div>
          )}
        </Container>
      </Section>
    </SiteLayout>
  );
}
