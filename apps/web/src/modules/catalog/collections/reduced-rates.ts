import type { CollectionConfig } from "payload";

import { hiddenFromNonStaff, nobody } from "../../core";
import { refuseSecondDocument } from "../../core/payload";
import { catalogStaff, refuseOtherSites } from "../access";
import { MAX_SEATS_PER_ORDER } from "../company-orders/definitions";
import { percentField, wholeNumber } from "./fields";

/**
 * The academy's rates for members of the association and for groups (Task 7.2; AC-10, ADR-034), in one document. Without it, or
 * empty, nobody gets either. PROVISIONAL: the same rates for every training.
 */
export const ReducedRates: CollectionConfig = {
  slug: "reduced-rates",
  labels: { singular: "Tarifs réduits", plural: "Tarifs réduits" },
  admin: {
    group: "Catalogue",
    hidden: hiddenFromNonStaff,
    description:
      "Réductions sur les commandes d’entreprises, pour toutes les formations. Une seule réduction s’applique par commande : la plus avantageuse, codes promo compris.",
  },
  access: {
    read: catalogStaff("manager"),
    create: catalogStaff("manager"),
    update: catalogStaff("manager"),
    delete: nobody,
  },
  hooks: {
    beforeValidate: [refuseOtherSites],
    beforeChange: [
      refuseSecondDocument(
        "reduced-rates",
        "Les tarifs réduits existent déjà. Modifiez-les au lieu d’en créer d’autres.",
      ),
    ],
  },
  fields: [
    {
      ...percentField("memberPercent", "Réduction des membres de Career Boost (%)", {
        required: false,
      }),
      admin: {
        step: 1,
        description:
          "Vide : pas de tarif membre. S’applique à toute la commande quand l’acheteur a une adhésion active avec le même compte.",
      },
    },
    {
      name: "groupRates",
      label: "Tarifs groupe",
      labels: { singular: "Palier", plural: "Paliers" },
      type: "array",
      maxRows: 5,
      admin: { description: "Vide : pas de tarif groupe." },
      validate: (value: unknown) => {
        const sizes = ((value ?? []) as { minSeats?: unknown }[]).map(({ minSeats }) => minSeats);
        return new Set(sizes).size === sizes.length
          ? true
          : "Deux paliers commencent au même nombre de places.";
      },
      fields: [
        {
          name: "minSeats",
          label: "À partir de (places)",
          type: "number",
          required: true,
          validate: wholeNumber(2, MAX_SEATS_PER_ORDER),
          admin: { step: 1 },
        },
        { ...percentField("percent", "Réduction (%)"), required: true },
      ],
    },
  ],
};
