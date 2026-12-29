import { APIError, type CollectionBeforeDeleteHook, type CollectionConfig } from "payload";

import { hiddenFromNonStaff } from "../../core";
import {
  rememberLiveBeforeChange,
  revalidateAfterChange,
  revalidateAfterDelete,
} from "../../core/payload";
import { catalogStaff, publishedOrCatalogStaff, refuseOtherSites } from "../access";
import { FORMATS, LEVELS, THEMES, type Choice } from "../definitions";
import { validateDuration } from "../duration";
import { validatePrice } from "../price";
import { simpleTextEditor, slugField } from "./fields";

const options = (choices: readonly Choice[]) =>
  choices.map(({ value, label }) => ({ value, label }));

const SUMMARY_MAX_LENGTH = 300;

/** A session cannot exist without its training (Task 6.2), nor a promo code kept for it (Task 7.2). */
const keepPlannedTrainings: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const { totalDocs } = await req.payload.count({
    collection: "public-sessions",
    where: { training: { equals: id } },
    overrideAccess: true,
    req,
  });
  if (totalDocs > 0) {
    throw new APIError(
      "Cette formation a des sessions : elle ne peut pas être supprimée. Dépubliez-la plutôt.",
      400,
      undefined,
      true,
    );
  }
  // Without it, a code kept for this training would become valid for all of them.
  const codes = await req.payload.count({
    collection: "promo-codes",
    where: { training: { equals: id } },
    overrideAccess: true,
    req,
  });
  if (codes.totalDocs > 0) {
    throw new APIError(
      "Des codes promo sont réservés à cette formation : supprimez-les ou changez leur formation d’abord.",
      400,
      undefined,
      true,
    );
  }
};

/**
 * A training of the academy's catalogue (Task 6.1; AC-01, AC-02). The field list is PROVISIONAL until the PO
 * validates it (docs/catalog.md). Its dated sessions are in `public-sessions`; orders come with M7.
 */
export const Trainings: CollectionConfig = {
  slug: "trainings",
  labels: { singular: "Formation", plural: "Formations" },
  admin: {
    group: "Catalogue",
    hidden: hiddenFromNonStaff,
    useAsTitle: "title",
    defaultColumns: ["title", "theme", "level", "format", "_status"],
    description:
      "Formations du catalogue de l’académie. Une formation n’est visible sur le site qu’une fois publiée.",
  },
  versions: { drafts: true },
  access: {
    read: publishedOrCatalogStaff,
    create: catalogStaff("editor"),
    update: catalogStaff("editor"),
    delete: catalogStaff("manager"),
    readVersions: catalogStaff("editor"),
  },
  hooks: {
    beforeValidate: [refuseOtherSites],
    beforeChange: [rememberLiveBeforeChange("trainings")],
    afterChange: [revalidateAfterChange("trainings")],
    beforeDelete: [keepPlannedTrainings],
    afterDelete: [revalidateAfterDelete("trainings")],
  },
  indexes: [{ fields: ["tenant", "slug"], unique: true }],
  fields: [
    {
      name: "title",
      label: "Titre",
      type: "text",
      required: true,
      localized: true,
    },
    slugField(
      "Fin de l’adresse de la page, après « /formations/ », par exemple « linux-embarque-bases ». " +
        "Évitez de la changer après la publication : les anciens liens ne marcheraient plus.",
    ),
    {
      name: "summary",
      label: "Résumé",
      type: "textarea",
      required: true,
      localized: true,
      maxLength: SUMMARY_MAX_LENGTH,
      admin: {
        description: `Une ou deux phrases, affichées dans le catalogue (${SUMMARY_MAX_LENGTH} caractères au plus).`,
      },
    },
    {
      type: "row",
      fields: [
        {
          name: "theme",
          label: "Thème",
          type: "select",
          required: true,
          index: true,
          options: options(THEMES),
        },
        {
          name: "level",
          label: "Niveau",
          type: "select",
          required: true,
          options: options(LEVELS),
        },
        {
          name: "format",
          label: "Format",
          type: "select",
          required: true,
          options: options(FORMATS),
        },
      ],
    },
    {
      name: "durationHours",
      label: "Durée (en heures)",
      type: "number",
      required: true,
      min: 0.5,
      admin: {
        step: 0.5,
        description: "Durée totale de la formation, par exemple 14 pour deux jours de 7 heures.",
      },
      validate: (value: unknown) => validateDuration(value),
    },
    {
      name: "onQuote",
      label: "Sur devis",
      type: "checkbox",
      defaultValue: false,
      admin: {
        description:
          "Cochez si la formation n’a pas de prix public ; laissez alors le prix vide. Le site affiche « Sur devis ».",
      },
    },
    {
      name: "priceExclTaxCents",
      label: "Prix hors taxes (en centimes)",
      type: "number",
      admin: {
        step: 1,
        description:
          "En centimes d’euro, sans virgule : tapez 120000 pour 1 200 €. L’aperçu sous le champ montre le prix affiché sur le site. " +
          "La mention de TVA reste à confirmer.",
        components: { afterInput: ["/modules/catalog/components/PricePreview#PricePreview"] },
      },
      validate: (value: unknown, { siblingData }: { siblingData: unknown }) =>
        validatePrice(value, (siblingData as { onQuote?: unknown }).onQuote),
    },
    {
      name: "objectives",
      label: "Objectifs",
      type: "richText",
      required: true,
      localized: true,
      editor: simpleTextEditor,
      admin: { description: "Ce que les participants sauront faire à la fin de la formation." },
    },
    {
      name: "programme",
      label: "Programme",
      type: "richText",
      required: true,
      localized: true,
      editor: simpleTextEditor,
      admin: { description: "Le contenu, par exemple jour par jour ou module par module." },
    },
    {
      name: "prerequisites",
      label: "Prérequis",
      type: "richText",
      required: true,
      localized: true,
      editor: simpleTextEditor,
      admin: { description: "S’il n’y en a pas, écrivez « Aucun prérequis »." },
    },
    {
      name: "trainer",
      label: "Formateur ou formatrice",
      type: "relationship",
      relationTo: "trainer-profiles",
      index: true,
      admin: {
        description:
          "Facultatif. Le nom n’apparaît sur le site que si le profil public de cette personne est publié.",
      },
    },
  ],
};
