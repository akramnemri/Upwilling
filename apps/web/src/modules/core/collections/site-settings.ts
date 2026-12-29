import type { CheckboxFieldValidation, CollectionConfig, TextareaField, TextField } from "payload";

import { FEATURE_COPY, FEATURE_DEFAULTS, SITE_FEATURES } from "../features/definitions";
import { anyone, hiddenFromNonStaff, nobody, siteRole, superAdminOnly } from "../access";
import { getEnv } from "../../../lib/env";
import type { SiteSetting } from "../../../payload-types";
import { checkPaymentSwitch } from "../legal-details";
import { revalidateSiteSettingsAfterChange } from "../revalidation/hooks";
import { refuseSecondDocument } from "./one-per-site";

/** What an editor reads when the site already has its settings (M3 follow-up, Essai 4 report). */
export const DUPLICATE_SETTINGS_MESSAGE =
  "Ce site a déjà ses réglages. Ouvrez « Réglages des sites » pour les modifier.";

/** One settings document per site, said in French (one-per-site.ts). */
export const refuseDuplicateSettings = refuseSecondDocument(
  "site-settings",
  DUPLICATE_SETTINGS_MESSAGE,
);

const legalField = <T extends "text" | "textarea">(
  type: T,
  name: string,
  label: string,
  description: string,
) =>
  ({ name, label, type, admin: { description } }) as T extends "text" ? TextField : TextareaField;

/** Managers learn here why nobody could pay, rather than from visitors. */
const paymentSwitch =
  (what: Parameters<typeof checkPaymentSwitch>[0]): CheckboxFieldValidation =>
  (value, { data }) =>
    checkPaymentSwitch(what, value, (data as Partial<SiteSetting>).legal, getEnv().DEPLOY_ENV);

/** Visitors follow this link: a web address, never a script or an unencrypted page. */
export function isAppointmentUrl(value: unknown): true | string {
  if (value === null || value === undefined || value === "") {
    return true;
  }
  return typeof value === "string" && URL.canParse(value) && new URL(value).protocol === "https:"
    ? true
    : "Saisissez une adresse complète qui commence par https://, ou laissez ce champ vide.";
}

/**
 * Settings of one site (01_ARCHITECTURE.md §6, Task 3.2): one document per tenant (multi-tenant plugin,
 * `isGlobal`). Only public values belong here; secrets are environment variables, never stored in the database.
 * Holds the site's kill switches (« Interrupteurs », Task 3.5c) and who publishes the site (Task 5.2).
 */
export const SiteSettings: CollectionConfig = {
  slug: "site-settings",
  labels: { singular: "Réglages du site", plural: "Réglages des sites" },
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "siteName",
    description:
      "Nom, coordonnées et informations légales affichés aux visiteurs, et interrupteurs des fonctions du site.",
  },
  access: {
    // Public values only: the sites show them to every visitor.
    read: anyone,
    // One document per site, created once (seed or super admin); the site's managers keep it up to date.
    create: superAdminOnly,
    update: siteRole("manager"),
    // One document per site, always present: it can be edited, never deleted.
    delete: nobody,
  },
  // Cached by the sites (Task 3.5b): a change refreshes them through the worker.
  hooks: {
    beforeChange: [refuseDuplicateSettings],
    afterChange: [revalidateSiteSettingsAfterChange],
  },
  fields: [
    {
      name: "siteName",
      label: "Nom du site",
      type: "text",
      required: true,
      localized: true,
    },
    {
      name: "contactEmail",
      label: "Adresse de contact",
      type: "email",
    },
    {
      // AC-17: a plain link to whatever booking tool the academy uses, no agenda integration.
      name: "appointmentUrl",
      label: "Lien de prise de rendez-vous",
      type: "text",
      validate: isAppointmentUrl,
      admin: {
        description:
          "Site de l'académie uniquement, facultatif. Adresse complète (https://…) de votre page de réservation ; " +
          "la page « Nous contacter » affiche alors « Prendre rendez-vous ».",
      },
    },
    {
      // Shown in the footer and on the legal page templates (content legal-pages.ts). Free text: the exact wording
      // comes from the organization's own documents, never from the application.
      name: "legal",
      label: "Informations légales",
      type: "group",
      admin: {
        description:
          "Affichées dans le pied de page et sur les modèles de pages légales. Une case vide apparaît " +
          "« [À compléter] » sur le site. Recopiez vos documents officiels et faites valider les textes.",
      },
      fields: [
        legalField(
          "text",
          "entityName",
          "Raison sociale",
          "Nom de la société ou de l'association.",
        ),
        legalField(
          "text",
          "legalForm",
          "Forme juridique",
          "Avec le capital social s'il y en a un.",
        ),
        legalField("textarea", "address", "Adresse du siège", "Rue, code postal et ville."),
        legalField(
          "text",
          "registration",
          "Immatriculation",
          "Numéro SIRET, RCS ou RNA, précédé de son nom.",
        ),
        legalField(
          "text",
          "vatNumber",
          "Numéro de TVA",
          "Site de l'académie uniquement, précédé de « TVA ».",
        ),
        legalField(
          "text",
          "trainingDeclaration",
          "Déclaration d'activité de formation",
          "Site de l'académie uniquement. Recopiez la mention officielle complète.",
        ),
        legalField("text", "contact", "Contact légal", "E-mail et téléphone de l'organisation."),
        legalField(
          "text",
          "publicationDirector",
          "Direction de la publication",
          "Nom et fonction.",
        ),
        legalField("textarea", "host", "Hébergeur", "Nom, adresse et téléphone."),
      ],
    },
    {
      // Kill switches (01_ARCHITECTURE.md §10.7): the site's managers turn a feature off when it misbehaves.
      name: "features",
      label: "Interrupteurs",
      type: "group",
      admin: {
        description:
          "Décochez une case pour couper la fonction sur ce site : en général, les visiteurs voient un message à la place. " +
          "Le changement apparaît sur le site à la deuxième visite.",
      },
      fields: SITE_FEATURES.map((feature) => {
        const copy = FEATURE_COPY[feature];
        return {
          name: feature,
          label: copy.label,
          type: "checkbox" as const,
          defaultValue: FEATURE_DEFAULTS[feature],
          ...(feature === "membership" ? { validate: paymentSwitch("les adhésions") } : {}),
          ...(feature === "donations" ? { validate: paymentSwitch("les dons") } : {}),
          ...(feature === "companyOrders"
            ? { validate: paymentSwitch("les commandes d’entreprises") }
            : {}),
          ...(feature === "bankTransfers"
            ? { validate: paymentSwitch("les paiements par virement") }
            : {}),
          ...("help" in copy ? { admin: { description: copy.help } } : {}),
        };
      }),
    },
  ],
};
