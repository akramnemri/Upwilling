import type { SiteLink } from "@upwilling/design-system/react";

import { buildSiteChrome, type SiteChromeContent } from "../../../modules/content";
import type { TenantSlug } from "../../../modules/core";

/** Header and footer of the one-page demo home pages (Tasks 2.4b, 2.5c): anchors to their own sections. */
const ITEMS: Readonly<Record<TenantSlug, readonly SiteLink[]>> = {
  upwilling: [
    { label: "Formations", href: "#formations" },
    { label: "Méthode", href: "#methode" },
    { label: "Tarifs", href: "#tarifs" },
    { label: "Questions fréquentes", href: "#faq" },
  ],
  careerboost: [
    { label: "L’association", href: "#association" },
    { label: "Nos actions", href: "#actions" },
    { label: "Actualités", href: "#actualites" },
    { label: "Questions fréquentes", href: "#faq" },
  ],
};

const DEMO = {
  upwilling: {
    cta: { label: "Demander un devis", href: "#contact" },
    titles: ["Le centre de formation", "Contact"],
  },
  careerboost: {
    cta: { label: "Adhérer", href: "#adherer" },
    titles: ["L’association", "Nous rejoindre"],
  },
} as const;

export function demoChrome(tenant: TenantSlug): SiteChromeContent {
  const chrome = buildSiteChrome(tenant, null, null);
  const { cta, titles } = DEMO[tenant];
  return {
    ...chrome,
    items: ITEMS[tenant],
    cta,
    footer: {
      ...chrome.footer,
      columns: [
        { title: titles[0], links: ITEMS[tenant] },
        { title: titles[1], links: [cta] },
      ],
    },
  };
}
