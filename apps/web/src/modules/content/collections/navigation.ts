import type { ArrayField, CollectionConfig, Field, RelationshipField, TextField } from "payload";

import { anyone, contentStaff, hiddenFromNonStaff, nobody, siteRole } from "../../core";
import { refuseSecondDocument, revalidateNavigationAfterChange } from "../../core/payload";
import { HREF_ERROR, HREF_HELP } from "../blocks/link-help";
import { isSafeHref } from "../page-rules";

const isEmpty = (value: unknown): boolean => value === undefined || value === null || value === "";

type LinkValues = { label?: unknown; page?: unknown; href?: unknown };

const pageField: RelationshipField = {
  name: "page",
  label: "Page du site",
  type: "relationship",
  relationTo: "pages",
  admin: {
    description:
      "Le lien suit la page si son adresse change, et disparaît du site tant qu'elle n'est pas publiée.",
  },
};

/** Where a link leads: a page chosen in the list, or a typed address, never both. */
const hrefField = (required: boolean): TextField => ({
  name: "href",
  label: "Ou une autre adresse",
  type: "text",
  admin: { description: `${HREF_HELP} Pour une partie de la page d'accueil : « /#contact ».` },
  validate: (value: unknown, { siblingData }: { siblingData: unknown }) => {
    const { label, page } = siblingData as LinkValues;
    if (isEmpty(value)) {
      return isEmpty(page) && (required || !isEmpty(label))
        ? "Choisissez une page ou écrivez une adresse."
        : true;
    }
    if (!isEmpty(page)) {
      return "Page ou adresse : gardez une seule des deux.";
    }
    return isSafeHref(value) ? true : HREF_ERROR;
  },
});

const linkRow = (required: boolean): Field[] => [
  {
    name: "label",
    label: "Texte du lien",
    type: "text",
    localized: true,
    // `required` alone would ask for a button's text even when there is no button.
    validate: (value: unknown, { siblingData }: { siblingData: unknown }) => {
      const { page, href } = siblingData as LinkValues;
      return isEmpty(value) && (required || !isEmpty(page) || !isEmpty(href))
        ? "Ajoutez le texte du lien."
        : true;
    },
  },
  pageField,
  hrefField(required),
];

const linksField = (name: string, label: string, maxRows: number, help?: string): ArrayField => ({
  name,
  label,
  type: "array",
  labels: { singular: "Lien", plural: "Liens" },
  maxRows,
  fields: linkRow(true),
  ...(help === undefined ? {} : { admin: { description: help } }),
});

/**
 * Header menu and footer of one site (Task 5.2, TR-05): one document per site, like its settings, but kept by the
 * people who write its pages. Whatever is left empty shows the default links (content site-chrome.ts).
 */
export const NavigationMenus: CollectionConfig = {
  slug: "navigation",
  labels: { singular: "Navigation", plural: "Navigation" },
  typescript: { interface: "Navigation" },
  admin: {
    hidden: hiddenFromNonStaff,
    description:
      "Menu et pied de page du site. Le changement apparaît sur le site à la deuxième visite. Les liens vers les " +
      "pages légales sont toujours affichés en bas de page.",
  },
  access: {
    // Every visitor sees it on every page.
    read: anyone,
    create: contentStaff,
    update: siteRole("editor"),
    // Emptying the lists brings the default links back.
    delete: nobody,
  },
  hooks: {
    beforeChange: [
      refuseSecondDocument(
        "navigation",
        "Ce site a déjà sa navigation. Ouvrez « Navigation » pour la modifier.",
      ),
    ],
    afterChange: [revalidateNavigationAfterChange],
  },
  fields: [
    linksField(
      "items",
      "Menu",
      7,
      "De gauche à droite, 7 liens au maximum. Sans lien, le site affiche son menu habituel.",
    ),
    {
      name: "button",
      label: "Bouton du menu",
      type: "group",
      admin: {
        description:
          "Facultatif : l'action principale du site. Laissez les cases vides pour ne pas afficher de bouton.",
      },
      fields: linkRow(false),
    },
    {
      name: "footerColumns",
      label: "Colonnes du pied de page",
      type: "array",
      labels: { singular: "Colonne", plural: "Colonnes" },
      maxRows: 4,
      admin: {
        description: "4 colonnes au maximum. Sans colonne, le site affiche ses liens habituels.",
      },
      fields: [
        { name: "title", label: "Titre", type: "text", required: true, localized: true },
        { ...linksField("links", "Liens", 8), minRows: 1, required: true },
      ],
    },
  ],
};
