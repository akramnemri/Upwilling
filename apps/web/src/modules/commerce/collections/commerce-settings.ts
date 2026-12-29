import type { CollectionConfig, TextFieldSingleValidation } from "payload";

import { hiddenFromNonStaff, nobody, siteRole, superAdminOnly } from "../../core";
import { VAT_REGIMES } from "../services/legal-settings";
import { COMMERCE_GROUP } from "./access";

const requiredOnceConfirmed: TextFieldSingleValidation = (value, { siblingData }) =>
  (siblingData as { confirmed?: unknown }).confirmed !== true ||
  (typeof value === "string" && value.trim() !== "") ||
  "Indiquez qui a validé ces réglages, et quand.";

/**
 * Legal and tax settings of one legal entity (ADR-011 update, D4), one document per site. Without a document the
 * provisional defaults apply (services/legal-settings.ts) and production sells nothing. Only a super admin changes
 * them: a wrong value ends up on real invoices.
 */
export const CommerceSettings: CollectionConfig = {
  slug: "commerce-settings",
  labels: { singular: "Réglages de vente", plural: "Réglages de vente" },
  access: {
    read: siteRole("manager"),
    create: superAdminOnly,
    update: superAdminOnly,
    delete: nobody,
  },
  admin: {
    group: COMMERCE_GROUP,
    hidden: hiddenFromNonStaff,
    description:
      "Choix juridiques et fiscaux de l’entité. Le site public ne vend rien tant qu’ils ne sont pas confirmés.",
  },
  fields: [
    {
      name: "confirmed",
      label: "Réglages validés par le comptable et le juriste",
      type: "checkbox",
      defaultValue: false,
      admin: {
        description:
          "En production, ouvre les ventes et rend les factures définitives. Avant de cocher, faites relire une facture et un avoir « SPÉCIMEN » par le comptable.",
      },
    },
    {
      name: "confirmedBy",
      label: "Validés par, le",
      type: "text",
      validate: requiredOnceConfirmed,
      admin: { condition: (data) => data.confirmed === true },
    },
    {
      name: "vatRegime",
      label: "Régime de TVA",
      type: "select",
      required: true,
      options: [...VAT_REGIMES],
    },
    {
      name: "vatMention",
      label: "Mention de TVA sur les factures",
      type: "text",
      required: true,
    },
    {
      name: "paymentTermsDays",
      label: "Délai de paiement des entreprises (jours)",
      type: "number",
      required: true,
      min: 0,
      max: 60,
      defaultValue: 30,
    },
    {
      name: "withdrawalDays",
      label: "Délai de rétractation des particuliers (jours)",
      type: "number",
      required: true,
      min: 10,
      max: 60,
      defaultValue: 14,
    },
    {
      name: "firstPaymentMaxPercent",
      label: "Premier versement maximal des particuliers (%)",
      type: "number",
      required: true,
      min: 0,
      max: 30,
      defaultValue: 30,
    },
    {
      name: "individualsPayOnline",
      label: "Les particuliers peuvent payer une formation en ligne",
      type: "checkbox",
      defaultValue: false,
    },
  ],
};
