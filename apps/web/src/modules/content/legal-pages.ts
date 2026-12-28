import type { SiteLink } from "@upwilling/design-system/react";

import type { SiteSetting } from "../../payload-types";
import type { TenantSlug } from "../core";

/**
 * The legal pages (Task 5.2): a template at each address until the site publishes its own page there. The templates
 * hold headings, the details entered in the site's settings, and visible placeholders. They never contain legal
 * wording: writing and validating it is a human task (CLAUDE.md), and the headings themselves are a proposal.
 */

export type LegalDetails = NonNullable<SiteSetting["legal"]>;

export const LEGAL_PAGE_SLUGS = ["mentions-legales", "confidentialite", "cookies"] as const;
export type LegalPageSlug = (typeof LEGAL_PAGE_SLUGS)[number];

const LINK_LABELS: Readonly<Record<LegalPageSlug, string>> = {
  "mentions-legales": "Mentions légales",
  confidentialite: "Confidentialité",
  cookies: "Cookies",
};

export const LEGAL_LINKS: readonly SiteLink[] = LEGAL_PAGE_SLUGS.map((slug) => ({
  label: LINK_LABELS[slug],
  href: `/${slug}`,
}));

const missing = (what: string): string => `[À compléter : ${what}]`;
const valueOr = (value: string | null | undefined, what: string): string =>
  value?.trim() ? value.trim().replace(/\s*\n\s*/g, ", ") : missing(what);

/** Who publishes the site, in one line for the footer; each missing detail stays visible as a placeholder. */
export function legalEntityLine(tenant: TenantSlug, legal: LegalDetails | null): string {
  return identity(tenant, legal).join(" · ");
}

function identity(tenant: TenantSlug, legal: LegalDetails | null): string[] {
  return [
    valueOr(legal?.entityName, "raison sociale"),
    valueOr(legal?.legalForm, "forme juridique"),
    valueOr(legal?.address, "adresse du siège"),
    valueOr(legal?.registration, "numéro d’immatriculation"),
    // Only the academy is a training organization (01_ARCHITECTURE.md §6).
    ...(tenant === "upwilling"
      ? [valueOr(legal?.trainingDeclaration, "déclaration d’activité de formation")]
      : []),
  ];
}

export type LegalTemplate = {
  title: string;
  sections: readonly { title: string; lines: readonly string[] }[];
};

export const isLegalPageSlug = (slug: string): slug is LegalPageSlug =>
  (LEGAL_PAGE_SLUGS as readonly string[]).includes(slug);

export function legalTemplate(
  slug: LegalPageSlug,
  tenant: TenantSlug,
  legal: LegalDetails | null,
): LegalTemplate {
  const text = missing("texte à fournir et à faire valider");
  const section = (title: string, ...lines: string[]) => ({
    title,
    lines: lines.length > 0 ? lines : [text],
  });

  switch (slug) {
    case "mentions-legales":
      return {
        title: "Mentions légales",
        sections: [
          section(
            "Éditeur du site",
            ...identity(tenant, legal),
            ...(tenant === "upwilling" ? [valueOr(legal?.vatNumber, "numéro de TVA")] : []),
            valueOr(legal?.contact, "e-mail et téléphone de contact"),
          ),
          section(
            "Directeur ou directrice de la publication",
            valueOr(legal?.publicationDirector, "nom et fonction"),
          ),
          section("Hébergeur", valueOr(legal?.host, "nom, adresse et téléphone de l’hébergeur")),
          section("Propriété intellectuelle"),
        ],
      };
    case "confidentialite":
      return {
        title: "Politique de confidentialité",
        sections: [
          section("Responsable du traitement", valueOr(legal?.entityName, "raison sociale")),
          section("Données collectées et finalités"),
          section("Bases légales"),
          section("Durées de conservation"),
          section("Destinataires et sous-traitants"),
          section("Vos droits et comment les exercer"),
        ],
      };
    case "cookies":
      return {
        title: "Cookies et mesure d’audience",
        sections: [
          section("Cookies utilisés par le site"),
          section("Mesure d’audience"),
          section("Vos choix"),
        ],
      };
  }
}
