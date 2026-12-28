import { APIError, type CollectionBeforeChangeHook, type CollectionConfig } from "payload";

import { SITE_FEATURES, FEATURE_COPY } from "../features/definitions";
import { anyone, hiddenFromNonStaff, nobody, siteRole, superAdminOnly } from "../access";
import { revalidateSiteSettingsAfterChange } from "../revalidation/hooks";

/** What an editor reads when the site already has its settings (M3 follow-up, Essai 4 report). */
export const DUPLICATE_SETTINGS_MESSAGE =
  "Ce site a déjà ses réglages. Ouvrez « Réglages des sites » pour les modifier.";

/** The tenant id of a document's `tenant` value: an id, or the tenant itself when populated. */
function tenantIdOf(value: unknown): number | string | null {
  if (typeof value === "number" || typeof value === "string") {
    return value;
  }
  if (typeof value === "object" && value !== null && "id" in value) {
    const { id } = value;
    return typeof id === "number" || typeof id === "string" ? id : null;
  }
  return null;
}

/**
 * One settings document per site: the database's unique index refuses a second one, but Payload reports that as
 * « Le champ suivant n'est pas valide : tenant », which nobody understands. This check says it in French first.
 * The unique index stays the guard against two creations at the same moment.
 *
 * Counted as the system (`overrideAccess`): the question is whether the site has settings at all, whoever may read
 * them; only the yes/no answer leaves the hook. Same request, so the count runs in the create's transaction.
 */
export const refuseDuplicateSettings: CollectionBeforeChangeHook = async ({
  data,
  operation,
  req,
}) => {
  if (operation !== "create") {
    return data;
  }
  const tenantId = tenantIdOf(data.tenant);
  if (tenantId === null) {
    // No site: the plugin's own validation refuses it.
    return data;
  }
  const { totalDocs } = await req.payload.count({
    collection: "site-settings",
    where: { tenant: { equals: tenantId } },
    overrideAccess: true,
    req,
  });
  if (totalDocs > 0) {
    throw new APIError(DUPLICATE_SETTINGS_MESSAGE, 400, undefined, true);
  }
  return data;
};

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
 * Holds the site's kill switches (« Interrupteurs », Task 3.5c). Logos and legal entity details join later
 * (Task 5.2).
 */
export const SiteSettings: CollectionConfig = {
  slug: "site-settings",
  labels: { singular: "Réglages du site", plural: "Réglages des sites" },
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "siteName",
    description:
      "Nom et coordonnées du site affichés aux visiteurs, et interrupteurs des fonctions du site.",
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
      // Kill switches (01_ARCHITECTURE.md §10.7): the site's managers turn a feature off when it misbehaves.
      name: "features",
      label: "Interrupteurs",
      type: "group",
      admin: {
        description:
          "Décochez une case pour couper la fonction sur ce site : les visiteurs voient un message à la place. " +
          "Le changement apparaît sur le site à la deuxième visite.",
      },
      fields: SITE_FEATURES.map((feature) => ({
        name: feature,
        label: FEATURE_COPY[feature].label,
        type: "checkbox" as const,
        defaultValue: true,
      })),
    },
  ],
};
