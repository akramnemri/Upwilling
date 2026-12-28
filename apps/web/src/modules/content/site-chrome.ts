import type { SiteLink } from "@upwilling/design-system/react";

import type { Navigation, Page } from "../../payload-types";
import type { TenantSlug } from "../core";
import { DOCUMENTS_PATH } from "../documents";
import { legalEntityLine, legalLinks, type LegalDetails } from "./legal-pages";
import { NEWS_PATH } from "./news";
import { HOME_PAGE_SLUG } from "./page-rules";

/** Header and footer of a site, as the design-system components take them. French copy. */
export interface SiteChromeContent {
  /** Accessible name of the logo link, e.g. "UpWilling, accueil". */
  homeLabel: string;
  /** Text of the skip link, the first focusable element of every page. */
  skipLinkLabel: string;
  navLabel: string;
  menuLabel: string;
  items: readonly SiteLink[];
  cta: SiteLink | null;
  footer: {
    columns: readonly { title: string; links: readonly SiteLink[] }[];
    legalNavLabel: string;
    legalLinks: readonly SiteLink[];
    legalEntity: string;
  };
}

const COMMON = {
  skipLinkLabel: "Aller au contenu",
  navLabel: "Navigation principale",
  menuLabel: "Menu",
} as const;

const HOME: SiteLink = { label: "Accueil", href: "/" };
/** The association's news (CB-05) and the academy's blog (AC-14): same collection, same address on each site. */
const NEWS: SiteLink = { label: "Actualités", href: NEWS_PATH };
const CONTACT: SiteLink = { label: "Nous contacter", href: "/contact" };

/**
 * What a site shows until its navigation is filled in the admin (Task 5.2): only pages the application itself
 * always has, so no link leads nowhere.
 */
const DEFAULT_LINKS: Readonly<
  Record<TenantSlug, { homeLabel: string; items: readonly SiteLink[]; cta: SiteLink }>
> = {
  upwilling: {
    homeLabel: "UpWilling, accueil",
    items: [HOME, { label: "Formations", href: "/formations" }, NEWS],
    cta: CONTACT,
  },
  careerboost: {
    homeLabel: "UpWilling Career Boost, accueil",
    items: [
      HOME,
      NEWS,
      { label: "Documents", href: DOCUMENTS_PATH },
      { label: "Devenir bénévole", href: "/benevolat" },
    ],
    cta: CONTACT,
  },
};

type NavigationLink = {
  label?: string | null;
  page?: number | Page | null;
  href?: string | null;
};

/**
 * A link chosen in the admin, or null when there is nothing to open: an unfinished link, or a page that visitors
 * cannot read (unpublished, deleted). The page is read with a visitor's rights, so an unpublished one stays an id.
 */
function toLink(link: NavigationLink | null | undefined): SiteLink | null {
  if (!link?.label) {
    return null;
  }
  if (typeof link.page === "object" && link.page !== null) {
    const { slug } = link.page;
    return { label: link.label, href: slug === HOME_PAGE_SLUG ? "/" : `/${slug}` };
  }
  return typeof link.page !== "number" && link.href ? { label: link.label, href: link.href } : null;
}

const toLinks = (links: readonly NavigationLink[] | null | undefined): SiteLink[] =>
  (links ?? []).map(toLink).filter((link) => link !== null);

/**
 * The header and footer of `tenant` (Task 5.2): its navigation document over the defaults, part by part. An empty
 * menu, or an empty list of footer columns, means "not filled in yet" and keeps the default one. The button belongs
 * to the menu: with a menu of its own, a site without a button shows none.
 */
export function buildSiteChrome(
  tenant: TenantSlug,
  navigation: Pick<Navigation, "items" | "button" | "footerColumns"> | null,
  legal: LegalDetails | null,
): SiteChromeContent {
  const { homeLabel, ...defaults } = DEFAULT_LINKS[tenant];
  const hasMenu = (navigation?.items ?? []).length > 0;
  const hasColumns = (navigation?.footerColumns ?? []).length > 0;

  return {
    ...COMMON,
    homeLabel,
    items: hasMenu ? toLinks(navigation?.items) : defaults.items,
    cta: hasMenu ? toLink(navigation?.button) : defaults.cta,
    footer: {
      columns: hasColumns
        ? (navigation?.footerColumns ?? [])
            .map(({ title, links }) => ({ title, links: toLinks(links) }))
            // A column whose pages are all unpublished would be a title over nothing.
            .filter(({ links }) => links.length > 0)
        : [{ title: "Le site", links: [...defaults.items, defaults.cta] }],
      legalNavLabel: "Informations légales",
      legalLinks: legalLinks(tenant),
      legalEntity: legalEntityLine(tenant, legal),
    },
  };
}
