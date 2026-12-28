import {
  APIError,
  type CollectionBeforeDeleteHook,
  type CollectionConfig,
  type FieldHook,
} from "payload";

import type { PromoCode } from "../../../payload-types";
import { hiddenFromNonStaff } from "../../core";
import { catalogStaff, refuseOtherSites } from "../access";
import {
  isPromoCode,
  normalizePromoCode,
  PROMO_CODE_MAX_LENGTH,
  PROMO_LABEL_MAX_LENGTH,
} from "../company-orders/promo-codes";
import { countCodeUses } from "../services/promo-code-uses";
import { parisDate, percentField, wholeNumber } from "./fields";

const MAX_USES = 100_000;
const MAX_AMOUNT_CENTS = 10_000_000;

const normalize: FieldHook<PromoCode> = ({ value }) =>
  typeof value === "string" ? normalizePromoCode(value) : (value as unknown);

/** For the admin only: the services count for themselves, with the code locked. */
const readUses: FieldHook<PromoCode> = ({ originalDoc, overrideAccess, req }) =>
  overrideAccess !== false || originalDoc?.id === undefined
    ? undefined
    : countCodeUses(req, originalDoc.id);

/** The orders keep the code's text, but its uses are counted through this link. */
const keepUsedCodes: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const { totalDocs } = await req.payload.count({
    collection: "company-orders",
    where: { promoCode: { equals: id } },
    overrideAccess: true,
    req,
  });
  if (totalDocs > 0) {
    throw new APIError(
      "Ce code a servi à des commandes : il ne peut pas être supprimé. Décochez plutôt « Utilisable ».",
      400,
      undefined,
      true,
    );
  }
};

/**
 * Codes that give a reduction on a company's order (Task 7.2; AC-10, ADR-036). Prices are the managers' business: the academy's
 * editors do not see them. Changing a code never changes the orders already made with it.
 */
export const PromoCodes: CollectionConfig = {
  slug: "promo-codes",
  labels: { singular: "Code promo", plural: "Codes promo" },
  disableDuplicate: true,
  defaultSort: "-createdAt",
  admin: {
    group: "Catalogue",
    hidden: hiddenFromNonStaff,
    useAsTitle: "code",
    defaultColumns: ["code", "label", "active", "endsAt", "uses", "maxUses"],
    description:
      "Réductions sur les commandes d’entreprises. Une seule réduction s’applique par commande, la plus avantageuse : un code ne s’ajoute ni au tarif groupe, ni au tarif membre.",
  },
  access: {
    read: catalogStaff("manager"),
    create: catalogStaff("manager"),
    update: catalogStaff("manager"),
    delete: catalogStaff("manager"),
  },
  hooks: { beforeValidate: [refuseOtherSites], beforeDelete: [keepUsedCodes] },
  indexes: [{ fields: ["tenant", "code"], unique: true }],
  fields: [
    {
      name: "active",
      label: "Utilisable",
      type: "checkbox",
      defaultValue: true,
      admin: {
        position: "sidebar",
        description:
          "Décochez pour arrêter ce code tout de suite. Les commandes déjà faites ne changent pas.",
      },
    },
    {
      name: "uses",
      label: "Utilisations en cours",
      type: "number",
      virtual: true,
      admin: {
        position: "sidebar",
        readOnly: true,
        description:
          "Commandes payées ou en attente de paiement. Une commande annulée ou à rembourser rend son utilisation.",
      },
      hooks: { afterRead: [readUses] },
    },
    {
      name: "code",
      label: "Code",
      type: "text",
      required: true,
      hooks: { beforeValidate: [normalize] },
      validate: (value: unknown) =>
        isPromoCode(value)
          ? true
          : `De 4 à ${String(PROMO_CODE_MAX_LENGTH)} caractères : lettres sans accent, chiffres et tirets.`,
      admin: {
        description:
          "Enregistré en majuscules ; l’acheteur peut le taper en minuscules. Pour un code réservé à quelques personnes, choisissez-en un difficile à deviner.",
      },
    },
    {
      name: "label",
      label: "Intitulé",
      type: "text",
      required: true,
      maxLength: PROMO_LABEL_MAX_LENGTH,
      admin: {
        description:
          "Visible par l’acheteur, sur la page de paiement et sur sa commande, par exemple « Offre de rentrée ».",
      },
    },
    {
      name: "kind",
      label: "Type de réduction",
      type: "select",
      required: true,
      defaultValue: "percent",
      options: [
        { value: "percent", label: "Pourcentage" },
        { value: "amount", label: "Montant fixe par personne" },
      ],
    },
    {
      ...percentField("percent", "Réduction (%)"),
      admin: { step: 1, condition: (data) => data.kind === "percent" },
    },
    {
      name: "amountCents",
      label: "Réduction par personne (en centimes)",
      type: "number",
      validate: wholeNumber(1, MAX_AMOUNT_CENTS),
      admin: {
        step: 1,
        condition: (data) => data.kind === "amount",
        description:
          "En centimes d’euro, sans virgule : tapez 5000 pour 50 € de moins par personne. Le code est refusé si le prix restant est inférieur à 0,50 €.",
      },
    },
    parisDate("startsAt", "Utilisable à partir du (heure de Paris)", { required: false }),
    {
      ...parisDate("endsAt", "Utilisable jusqu’au (heure de Paris)"),
      validate: (value: unknown, { data }: { data: unknown }) => {
        if (value === null || value === undefined || value === "") {
          return "Ce champ est obligatoire.";
        }
        const startsAt = (data as Partial<PromoCode>).startsAt;
        return !startsAt || new Date(value as string) > new Date(startsAt)
          ? true
          : "La fin doit être après le début.";
      },
    },
    {
      name: "training",
      label: "Réservé à la formation",
      type: "relationship",
      relationTo: "trainings",
      index: true,
      admin: { description: "Vide : valable pour toutes les formations." },
    },
    {
      name: "maxUses",
      label: "Nombre total d’utilisations",
      type: "number",
      required: true,
      validate: wholeNumber(1, MAX_USES),
      admin: {
        step: 1,
        description: "Une commande compte pour une utilisation, quel que soit le nombre de places.",
      },
    },
    {
      name: "maxUsesPerAccount",
      label: "Utilisations par compte",
      type: "number",
      required: true,
      defaultValue: 1,
      validate: wholeNumber(1, MAX_USES),
      admin: { step: 1 },
    },
  ],
};
