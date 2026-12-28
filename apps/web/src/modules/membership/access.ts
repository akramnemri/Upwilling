import {
  APIError,
  type Access,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
  type Where,
} from "payload";

import { isContentStaff, isSuperAdmin, siteIdsWithRole } from "../core";
import { siteIdOf, worksOnSite } from "../core/payload";
import { MEMBERSHIP_SITE } from "./definitions";

/**
 * Access to memberships (Task 5.5). Same shape as the catalogue's (catalog/access.ts), for the association: tenant-scoped
 * collections that exist for one site only. The academy's staff are refused, whatever their level.
 */

// Kept here too, for the one rule below that cannot wait for an answer. Tenant ids never change.
let membershipSiteId: number | undefined;

async function managesMembers(req: PayloadRequest): Promise<boolean> {
  membershipSiteId = await siteIdOf(req, MEMBERSHIP_SITE);
  return worksOnSite(req, MEMBERSHIP_SITE, "manager");
}

/** Super admins and the association's managers: amounts and members are not an editor's business. */
export const membershipManager: Access = ({ req }) => managesMembers(req);

/** Visitors read the plans one can choose now, never the ones being prepared or withdrawn. */
export const ACTIVE_PLANS: Where = { active: { equals: true } };

export const activePlansOrMembershipManager: Access = ({ req }) =>
  isContentStaff(req.user) ? managesMembers(req) : ACTIVE_PLANS;

/** The field that says whose a record is. */
type OwnerField = "member" | "account";

const ownRecords = (field: OwnerField, req: PayloadRequest): Where | false =>
  req.user === null ? false : { [field]: { equals: req.user.id } };

const ownOrManager =
  (field: OwnerField): Access =>
  async ({ req }) =>
    (await managesMembers(req)) || ownRecords(field, req);

/** Personal data: the association's managers read them all, anybody else reads their own. */
export const ownMembershipsOrManager = ownOrManager("member");
export const ownReceiptsOrManager = ownOrManager("account");

/**
 * The multi-tenant plugin adds « on one of your sites » to every rule, which would hide their own membership from
 * people without a site, or on the academy's. Only the association's managers keep that condition.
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
    const manages =
      isSuperAdmin(req.user) ||
      (membershipSiteId !== undefined &&
        siteIdsWithRole(req.user, "manager").includes(membershipSiteId));
    return accessKey !== "read" || manages ? accessResult : ownRecords(field, req);
  };
export const ownMembershipsOnAnySite = ownOnAnySite("member");
export const ownReceiptsOnAnySite = ownOnAnySite("account");

export const OTHER_SITE_MESSAGE =
  "Les adhésions appartiennent au site de l’association. Choisissez « Career Boost » dans le menu « Site », puis recommencez.";

/** A super admin works on every site: this keeps them from filing a plan under the academy. */
export const refuseOtherSites: CollectionBeforeValidateHook = async ({
  data,
  originalDoc,
  req,
}) => {
  const tenant: unknown = data?.tenant ?? (originalDoc as { tenant?: unknown } | undefined)?.tenant;
  const id = typeof tenant === "object" && tenant !== null && "id" in tenant ? tenant.id : tenant;
  // No site at all: the plugin's own validation refuses it.
  if (id !== undefined && id !== null && Number(id) !== (await siteIdOf(req, MEMBERSHIP_SITE))) {
    throw new APIError(OTHER_SITE_MESSAGE, 400, undefined, true);
  }
  return data;
};
