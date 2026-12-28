/**
 * Example of the page presenting the people who run the association (Task 5.7, CB-01), made with the existing blocks:
 * no collection of its own (docs/modules/bureau-page.md). Invented names only; the PO enters the real people, with
 * their agreement.
 */
import type { Page } from "../src/payload-types";

export const SEED_BUREAU_PAGE = {
  slug: "bureau",
  title: "Le bureau (démonstration)",
  layout: [
    {
      blockType: "hero",
      title: "Le bureau de l’association",
      lead: "Page de démonstration : les personnes et les rôles ci-dessous sont inventés.",
      actions: [{ label: "Lire les documents officiels", href: "/documents" }],
    },
    {
      blockType: "features",
      title: "Les membres du bureau",
      items: [
        {
          icon: "users",
          title: "Prénom Exemple A.",
          text: "Présidence. Représente l’association (exemple).",
        },
        {
          icon: "users",
          title: "Prénom Exemple B.",
          text: "Trésorerie. Tient les comptes (exemple).",
        },
        {
          icon: "users",
          title: "Prénom Exemple C.",
          text: "Secrétariat. Prépare les assemblées (exemple).",
        },
      ],
    },
  ],
} satisfies { slug: string; title: string; layout: NonNullable<Page["layout"]> };
