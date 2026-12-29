import {
  APIError,
  type Access,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
  type Where,
} from "payload";

import { isContentStaff, isSuperAdmin, PUBLISHED, siteIdsWithRole, type SiteRole } from "../core";
import { CATALOG_SITE } from "./definitions";

/**
 * Access to the catalogue (Task 6.1). The collections are tenant-scoped like any other, with one more rule: they
 * exist for the academy only. Staff of the association get a plain refusal, which also hides the collections from
 * their admin menu; the multi-tenant plugin still adds its own per-site condition on top.
 */

// Tenant ids never change once the migration created them.
let catalogSiteId: number | undefined;

/** A system lookup of a public fact (which id the academy has), made for whoever sends the request. */
async function findCatalogSiteId(req: PayloadRequest): Promise<number> {
  if (catalogSiteId === undefined) {
    const result = await req.payload.find({
      collection: "tenants",
      where: { slug: { equals: CATALOG_SITE } },
      depth: 0,
      limit: 1,
      overrideAccess: true,
      req,
    });
    const site = result.docs[0];
    if (site === undefined) {
      throw new Error(`tenant '${CATALOG_SITE}' is missing: run the migrations`);
    }
    catalogSiteId = site.id;
  }
  return catalogSiteId;
}

export async function worksOnCatalog(req: PayloadRequest, minimum: SiteRole): Promise<boolean> {
  if (isSuperAdmin(req.user)) {
    return true;
  }
  const siteIds = siteIdsWithRole(req.user, minimum);
  return siteIds.length > 0 && siteIds.includes(await findCatalogSiteId(req));
}

/** Super admins, and staff with at least `minimum` on the academy site. */
export function catalogStaff(minimum: SiteRole): Access {
  return ({ req }) => worksOnCatalog(req, minimum);
}

/** Academy staff read drafts too; visitors, trainers and public accounts read what is published. */
export const publishedOrCatalogStaff: Access = ({ req }) =>
  isContentStaff(req.user) ? worksOnCatalog(req, "editor") : PUBLISHED;

/** Visitors read the sessions that are, or were, public; never the ones being prepared. */
export const VISIBLE_SESSIONS: Where = { status: { in: ["open", "cancelled"] } };

export const visibleSessionsOrCatalogStaff: Access = ({ req }) =>
  isContentStaff(req.user) ? worksOnCatalog(req, "editor") : VISIBLE_SESSIONS;

/** The field that says whose a record is. */
type OwnerField = "participant" | "buyer";

const ownRecords = (field: OwnerField, req: PayloadRequest): Where | false =>
  req.user === null ? false : { [field]: { equals: req.user.id } };

const ownOrCatalogManager =
  (field: OwnerField): Access =>
  async ({ req }) =>
    (await worksOnCatalog(req, "manager")) || ownRecords(field, req);

/** Personal data: the academy's managers read them all, anybody else reads their own. */
export const ownReservationsOrCatalogManager = ownOrCatalogManager("participant");
export const ownCompanyOrdersOrCatalogManager = ownOrCatalogManager("buyer");

/**
 * The multi-tenant plugin adds « on one of your sites » to every rule, which would hide their own records from
 * people without a site, or on the association's. Only the academy's managers, who read everything, keep that condition.
 */
const ownOnAnySite =
  (field: OwnerField) =>
  ({
    accessKey,
    accessResult,
    req,
  }: {
    accessKey: string;
    accessResult: boolean | Where;
    req: PayloadRequest;
  }): boolean | Where => {
    // Known by now for anybody who manages a site: the rule above, which ran first, looked it up.
    const managesCatalog =
      isSuperAdmin(req.user) ||
      (catalogSiteId !== undefined && siteIdsWithRole(req.user, "manager").includes(catalogSiteId));
    return accessKey !== "read" || managesCatalog ? accessResult : ownRecords(field, req);
  };
export const ownReservationsOnAnySite = ownOnAnySite("participant");
export const ownCompanyOrdersOnAnySite = ownOnAnySite("buyer");

export const OTHER_SITE_MESSAGE =
  "Le catalogue appartient au site de l’académie. Choisissez « UpWilling Académie » dans le menu « Site », puis recommencez.";

/** A super admin works on every site: this keeps them from filing a training under the association. */
export const refuseOtherSites: CollectionBeforeValidateHook = async ({
  data,
  originalDoc,
  req,
}) => {
  const tenant: unknown = data?.tenant ?? (originalDoc as { tenant?: unknown } | undefined)?.tenant;
  const id = typeof tenant === "object" && tenant !== null && "id" in tenant ? tenant.id : tenant;
  // No site at all: the plugin's own validation refuses it.
  if (id !== undefined && id !== null && Number(id) !== (await findCatalogSiteId(req))) {
    throw new APIError(OTHER_SITE_MESSAGE, 400, undefined, true);
  }
  return data;
};
