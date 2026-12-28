import {
  Breadcrumbs,
  Container,
  Section,
  type BreadcrumbLink,
} from "@upwilling/design-system/react";
import type { ReactNode } from "react";

import {
  NEWS_PATH,
  SITE_CHROME,
  SiteLayout,
  type SiteChromeContent,
} from "../../../modules/content";
import type { TenantSlug } from "../../../modules/core";

export const NEWS_LINK: BreadcrumbLink = { label: "Actualités", href: NEWS_PATH };

/**
 * The default header and footer point at sections of a home page that does not exist yet: from here those links
 * would do nothing. Until the navigation comes from the CMS (Task 5.2), only the links that work are kept.
 */
function newsChrome(tenant: TenantSlug): SiteChromeContent {
  const chrome = SITE_CHROME[tenant];
  return {
    ...chrome,
    items: [NEWS_LINK],
    cta: null,
    footer: { ...chrome.footer, columns: [{ title: "Suivre nos activités", links: [NEWS_LINK] }] },
  };
}

/** The frame of the news pages (Task 5.3): header, breadcrumb, content, footer. */
export function NewsShell({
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
    <SiteLayout tenant={tenant} chrome={newsChrome(tenant)}>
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
