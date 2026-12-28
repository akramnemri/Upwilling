import type {
  ArrayField,
  Field,
  SelectField,
  TextareaField,
  TextField,
  UploadField,
} from "payload";

import { isSafeHref, PAGE_SLUG_PATTERN } from "../page-rules";
import { BLOCK_ICON_LABELS, BLOCK_ICON_NAMES } from "./icons";
import { HREF_ERROR, HREF_HELP } from "./link-help";

/**
 * Fields shared by the page blocks (Task 5.1). Labels and help are written for editors who are not developers. A
 * `required` field may stay empty in a draft; Payload checks it when the page is published.
 */

export function textField(
  name: string,
  label: string,
  options: { required?: boolean; help?: string; maxLength?: number } = {},
): TextField {
  return {
    name,
    label,
    type: "text",
    required: options.required ?? false,
    ...(options.maxLength === undefined ? {} : { maxLength: options.maxLength }),
    ...(options.help === undefined ? {} : { admin: { description: options.help } }),
  };
}

export function textareaField(
  name: string,
  label: string,
  options: { required?: boolean; help?: string } = {},
): TextareaField {
  return {
    name,
    label,
    type: "textarea",
    required: options.required ?? false,
    ...(options.help === undefined ? {} : { admin: { description: options.help } }),
  };
}

/** A list of rows (cards, steps, figures): how many are allowed, and what one of them is called. */
export function listField(
  name: string,
  label: string,
  options: {
    one: string;
    many: string;
    min: number;
    max: number;
    fields: Field[];
    help?: string;
  },
): ArrayField {
  return {
    name,
    label,
    type: "array",
    labels: { singular: options.one, plural: options.many },
    required: options.min > 0,
    ...(options.min > 0 ? { minRows: options.min } : {}),
    maxRows: options.max,
    fields: options.fields,
    ...(options.help === undefined ? {} : { admin: { description: options.help } }),
  };
}

/** A list of short sentences (advantages, trust points). */
export const pointsField = (name: string, label: string, min: number, max: number): ArrayField =>
  listField(name, label, {
    one: "Point",
    many: "Points",
    min,
    max,
    fields: [textField("text", "Texte", { required: true })],
  });

export const hrefField = (name: string, label: string, required: boolean): TextField => ({
  name,
  label,
  type: "text",
  required,
  admin: { description: HREF_HELP },
  validate: (value: unknown) => {
    if (value === undefined || value === null || value === "") {
      return required ? "Ce champ est requis." : true;
    }
    return isSafeHref(value) ? true : HREF_ERROR;
  },
});

/** A button: both parts or none, so a page never shows a button that leads nowhere. */
export const buttonField = (name: string, label: string): Field => ({
  name,
  label,
  type: "group",
  admin: {
    description: "Facultatif : laissez les deux cases vides pour ne pas afficher de bouton.",
  },
  fields: [
    {
      name: "label",
      label: "Texte du bouton",
      type: "text",
      validate: (value: unknown, { siblingData }: { siblingData: unknown }) =>
        isEmpty(value) && !isEmpty((siblingData as { href?: unknown }).href)
          ? "Ajoutez le texte du bouton."
          : true,
    },
    {
      name: "href",
      label: "Lien du bouton",
      type: "text",
      admin: { description: HREF_HELP },
      validate: (value: unknown, { siblingData }: { siblingData: unknown }) => {
        if (isEmpty(value)) {
          return isEmpty((siblingData as { label?: unknown }).label)
            ? true
            : "Ajoutez le lien du bouton.";
        }
        return isSafeHref(value) ? true : HREF_ERROR;
      },
    },
  ],
});

const isEmpty = (value: unknown): boolean => value === undefined || value === null || value === "";

export const iconField: SelectField = {
  name: "icon",
  label: "Icône",
  type: "select",
  options: BLOCK_ICON_NAMES.map((value) => ({ value, label: BLOCK_ICON_LABELS[value] })),
  admin: { description: "Facultatif." },
};

/**
 * An image of the page's own site. The multi-tenant plugin filters `relationship` fields only (3.94.2), so an
 * upload field carries the rule itself; Payload applies it to the picker and again when the page is published.
 */
export function imageField(name: string, label: string, help: string): UploadField {
  return {
    name,
    label,
    type: "upload",
    relationTo: "media",
    admin: { description: help },
    filterOptions: ({ data }) => {
      const tenant: unknown = (data as { tenant?: unknown } | undefined)?.tenant;
      const id =
        typeof tenant === "object" && tenant !== null && "id" in tenant ? tenant.id : tenant;
      return typeof id === "number" || typeof id === "string"
        ? { and: [{ tenant: { equals: id } }, { mimeType: { contains: "image/" } }] }
        : false;
    },
  };
}

/** The opening of most sections: small label, title, introduction. */
export const introFields: Field[] = [
  textField("eyebrow", "Surtitre", { help: "Facultatif. Quelques mots au-dessus du titre." }),
  textField("title", "Titre", { required: true }),
  textareaField("lead", "Introduction", { help: "Facultatif. Une ou deux phrases sous le titre." }),
];

const BACKGROUND_LABELS = {
  surface: "Blanc",
  muted: "Gris clair",
  primary: "Couleur principale du site",
} as const;

/**
 * Presentation settings, folded at the end of every block. The main color is offered only where the section stays
 * readable on it (`StatsBand`): on the others, buttons and step numbers would disappear into the background.
 */
export function displayFields(
  backgrounds: readonly (keyof typeof BACKGROUND_LABELS)[] = ["surface", "muted"],
): Field {
  return {
    type: "collapsible",
    label: "Affichage",
    admin: { initCollapsed: true },
    fields: [
      {
        name: "background",
        label: "Fond",
        type: "select",
        options: backgrounds.map((value) => ({ value, label: BACKGROUND_LABELS[value] })),
        admin: { description: "Facultatif. Sans choix, le fond habituel de ce bloc est utilisé." },
      },
      {
        name: "anchor",
        label: "Ancre",
        type: "text",
        admin: {
          description:
            "Facultatif. Un mot (par exemple « contact ») pour qu'un lien « #contact » mène à ce bloc.",
        },
        validate: (value: unknown) =>
          isEmpty(value) || (typeof value === "string" && PAGE_SLUG_PATTERN.test(value))
            ? true
            : "Minuscules, chiffres et tirets seulement.",
      },
    ],
  };
}
