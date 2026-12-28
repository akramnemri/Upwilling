import { getTenantFromCookie } from "@payloadcms/plugin-multi-tenant/utilities";
import {
  APIError,
  type CollectionBeforeValidateHook,
  type CollectionConfig,
  type Field,
  type PayloadRequest,
  type Plugin,
  type TypeWithID,
} from "payload";

import { isContentStaff, isSuperAdmin, siteIdsWithRole } from "../access/roles";

/**
 * No content without a site. The multi-tenant plugin fills in the site from its `payload-tenant` cookie, which the
 * admin only sets in the browser after its first page: when that first page is a creation screen, the site stays
 * empty. Its field validation then refuses the save on a field nobody sees, and draft saves, which skip field
 * validation, store a document that belongs to no site and that its author cannot read.
 *
 * Runs after the multi-tenant plugin, on every collection it gave a `tenant` field:
 * - staff of exactly one site: that site, taken from the account;
 * - staff of several sites, and super admins: refused in French when no site was sent, drafts included;
 * - a site that was sent is never changed: the plugin's membership check and the collections' own checks follow.
 *
 * Writes without a staff user (seed, jobs, public forms, reservations) are left alone.
 */
export const MISSING_SITE_MESSAGE =
  "Aucun site n’est choisi. Choisissez le site de ce contenu, puis enregistrez de nouveau.";

export const requireSite: Plugin = (config) => ({
  ...config,
  collections: (config.collections ?? []).map((collection) =>
    collection.fields.some(isSiteField) ? withRequiredSite(collection) : collection,
  ),
  admin: {
    ...config.admin,
    components: {
      ...config.admin?.components,
      header: [
        ...(config.admin?.components?.header ?? []),
        "/modules/core/components/MissingSiteNotice#MissingSiteNotice",
      ],
    },
  },
});

function isSiteField(field: Field): boolean {
  return field.type === "relationship" && field.name === "tenant";
}

function withRequiredSite(collection: CollectionConfig): CollectionConfig {
  return {
    ...collection,
    fields: collection.fields.map((field) => (isSiteField(field) ? withOwnSite(field) : field)),
    hooks: {
      ...collection.hooks,
      // First, so that the plugin's membership check and the collection's own checks see the site filled in here.
      beforeValidate: [fillInOrRefuse, ...(collection.hooks?.beforeValidate ?? [])],
    },
  };
}

/** The site of someone who works on exactly one; undefined for everyone else, super admins included. */
function onlySiteOf(user: PayloadRequest["user"]): number | string | undefined {
  if (isSuperAdmin(user)) {
    return undefined;
  }
  const ids = new Set(siteIdsWithRole(user, "editor"));
  return ids.size === 1 ? [...ids][0] : undefined;
}

/** Staff of several sites, or of all of them, who have not chosen one in the admin's menu. */
export function mustChooseSite(req: PayloadRequest): boolean {
  return (
    isContentStaff(req.user) &&
    onlySiteOf(req.user) === undefined &&
    getTenantFromCookie(req.headers, "number") === null
  );
}

/**
 * The default the creation screen shows and Payload uses when no site is sent. The plugin's own default stays (the
 * site chosen in the admin's menu), except its last resort on autosaved collections: the first of several sites.
 */
function withOwnSite(field: Field): Field {
  if (field.type !== "relationship") {
    return field;
  }
  const chosenInMenu = field.defaultValue as
    ((args: { req: PayloadRequest }) => Promise<unknown>) | undefined;
  return {
    ...field,
    defaultValue: async (args: { req: PayloadRequest }): Promise<unknown> => {
      const { req } = args;
      const onlySite = onlySiteOf(req.user);
      if (onlySite !== undefined) {
        return onlySite;
      }
      return mustChooseSite(req) ? null : chosenInMenu?.(args);
    },
  };
}

const isEmpty = (site: unknown) => site === undefined || site === null || site === "";

const fillInOrRefuse: CollectionBeforeValidateHook<TypeWithID & { tenant?: unknown }> = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (data === undefined || !isContentStaff(req.user) || !isEmpty(data.tenant)) {
    return data;
  }
  if (operation !== "create") {
    // Records from before sites existed stay editable; a document that has a site cannot lose it.
    if ("tenant" in data && !isEmpty(originalDoc?.tenant)) {
      throw new APIError(MISSING_SITE_MESSAGE, 400, undefined, true);
    }
    return data;
  }
  const onlySite = onlySiteOf(req.user);
  if (onlySite === undefined) {
    throw new APIError(MISSING_SITE_MESSAGE, 400, undefined, true);
  }
  return { ...data, tenant: onlySite };
};
