import { Breadcrumbs, Container, Section } from "@upwilling/design-system/react";
import type { BreadcrumbLink } from "@upwilling/design-system/react";
import type { ReactNode } from "react";

import { CATALOG_PATH } from "../../../modules/catalog";
import { SiteLayout } from "../../../modules/content/server";
import type { TenantSlug } from "../../../modules/core";

const CATALOG_LINK = { label: "Formations", href: CATALOG_PATH };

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
    <SiteLayout tenant={tenant}>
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
