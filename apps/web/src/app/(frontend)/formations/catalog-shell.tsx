import { Breadcrumbs, Container, Section } from "@upwilling/design-system/react";
import type { BreadcrumbLink } from "@upwilling/design-system/react";
import type { ReactNode } from "react";

import { CATALOG_PATH } from "../../../modules/catalog";
import { SITE_CHROME, SiteLayout, type SiteChromeContent } from "../../../modules/content";
import type { TenantSlug } from "../../../modules/core";

const CATALOG_LINK = { label: "Formations", href: CATALOG_PATH };

/**
 * The academy's header and footer point at sections of a home page that does not exist yet (`#contact`,
 * `#tarifs`): from the catalogue those links would do nothing. Until the navigation comes from the CMS (Task 5.2),
 * the catalogue keeps the links that work.
 */
function catalogChrome(tenant: TenantSlug): SiteChromeContent {
  const chrome = SITE_CHROME[tenant];
  return {
    ...chrome,
    items: [CATALOG_LINK],
    cta: null,
    footer: {
      ...chrome.footer,
      columns: [{ title: "Le centre de formation", links: [CATALOG_LINK] }],
    },
  };
}

/** The frame of every catalogue page (Task 6.1): header, breadcrumb, content, footer. */
export function CatalogShell({
  tenant,
  parents = [],
  current,
  children,
}: Readonly<{
  tenant: TenantSlug;
  /** Pages between the home page and this one. */
  parents?: readonly BreadcrumbLink[];
  current: string;
  children: ReactNode;
}>) {
  return (
    <SiteLayout tenant={tenant} chrome={catalogChrome(tenant)}>
      <Section as="div" spacing="sm">
        <Container>
          <Breadcrumbs
            label="Fil d’Ariane"
            items={[{ label: "Accueil", href: "/" }, ...parents]}
            current={current}
          />
        </Container>
      </Section>
      {children}
    </SiteLayout>
  );
}

export const CATALOG_PARENT: BreadcrumbLink = CATALOG_LINK;
