import type { SiteLink } from "@upwilling/design-system/react";

import type { SiteSetting } from "../../payload-types";
import type { TenantSlug } from "../core";

/**
 * The legal pages (Task 5.2), and the regulatory pages of the academy (Task 6.4, AC-15): a template at each address
 * until the site publishes its own page there. The templates hold headings, the details entered in the site's
 * settings, and visible placeholders. They never contain legal wording, commitments or figures: writing and
 * validating them is a human task (CLAUDE.md), and the headings themselves are a proposal.
 */

export type LegalDetails = NonNullable<SiteSetting["legal"]>;

const COMMON_SLUGS = ["mentions-legales", "confidentialite", "cookies"] as const;
/** What a training organization publishes (Stratégie web): the association has no such page. */
const TRAINING_ORGANIZATION_SLUGS = [
  "conditions-generales-de-vente",
  // Not « accessibilite »: that word also names the statement about the website's own accessibility.
  "accessibilite-handicap",
  "indicateurs-de-resultats",
] as const;
/** Where visitors can refuse the audience measurement (Task 5.8b), on the template and on the published page alike. */
export const PRIVACY_PAGE_SLUG = "confidentialite" satisfies (typeof COMMON_SLUGS)[number];

export type LegalPageSlug =
  (typeof COMMON_SLUGS)[number] | (typeof TRAINING_ORGANIZATION_SLUGS)[number];

/** The addresses that have a template on this site, in the order of its footer. */
export const legalPageSlugs = (tenant: TenantSlug): readonly LegalPageSlug[] =>
  tenant === "upwilling" ? [...COMMON_SLUGS, ...TRAINING_ORGANIZATION_SLUGS] : COMMON_SLUGS;

const LINK_LABELS: Readonly<Record<LegalPageSlug, string>> = {
  "mentions-legales": "Mentions légales",
  confidentialite: "Confidentialité",
  cookies: "Cookies",
  "conditions-generales-de-vente": "Conditions générales de vente",
  "accessibilite-handicap": "Accessibilité et handicap",
  "indicateurs-de-resultats": "Indicateurs de résultats",
};

export const legalLinks = (tenant: TenantSlug): readonly SiteLink[] =>
  legalPageSlugs(tenant).map((slug) => ({ label: LINK_LABELS[slug], href: `/${slug}` }));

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

/** Whether this site has a template at `slug`; the other site's templates do not exist here. */
export const isLegalPageSlug = (tenant: TenantSlug, slug: string): slug is LegalPageSlug =>
  (legalPageSlugs(tenant) as readonly string[]).includes(slug);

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
    case "conditions-generales-de-vente":
      return {
        title: "Conditions générales de vente",
        sections: [
          section(
            "Organisme de formation",
            ...identity(tenant, legal),
            valueOr(legal?.contact, "e-mail et téléphone de contact"),
          ),
          section("Inscription et commande"),
          section("Prix et paiement"),
          section("Rétractation, annulation et report"),
          section("Réclamations et litiges"),
        ],
      };
    case "accessibilite-handicap":
      return {
        title: "Accessibilité aux personnes en situation de handicap",
        sections: [
          section(
            "Votre interlocuteur ou interlocutrice",
            missing("nom, e-mail et téléphone de la personne à contacter"),
          ),
          section("Adaptation des formations"),
          section("Accès aux locaux"),
        ],
      };
    case "indicateurs-de-resultats":
      return {
        title: "Indicateurs de résultats",
        sections: [
          section(
            "Période et formations concernées",
            missing("période, formations et nombre de personnes formées"),
          ),
          section("Résultats", missing("indicateurs retenus et chiffres vérifiés")),
          section("Méthode de calcul", missing("définition et source de chaque indicateur")),
          section("Dernière mise à jour", missing("date")),
        ],
      };
  }
}
