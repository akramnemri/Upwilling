import type { Access, CollectionConfig, PayloadRequest, Where } from "payload";

import { isSuperAdmin, nobody, siteIdsWithRole, siteRole } from "../../core";

/**
 * Commerce records hold customers' personal data and money: only the site's managers read them, and nobody writes
 * them through the admin or the API. Every change goes through this module's services, which run as the system
 * after checking the acting user themselves.
 */
export const commerceAccess = {
  read: siteRole("manager"),
  create: nobody,
  update: nobody,
  delete: nobody,
} satisfies CollectionConfig["access"];

/** A buyer reads their own invoices, a site's managers those of that site: both, when a manager also buys. */
const readableInvoices = ({ user }: PayloadRequest): boolean | Where => {
  if (user === null || isSuperAdmin(user)) {
    return user !== null;
  }
  const own: Where = { account: { equals: user.id } };
  const siteIds = siteIdsWithRole(user, "manager");
  return siteIds.length === 0 ? own : { or: [own, { tenant: { in: siteIds } }] };
};
export const ownInvoicesOrManager: Access = ({ req }) => readableInvoices(req);

/**
 * The multi-tenant plugin adds « on one of your sites » to every rule, which would hide their own invoices from people without a
 * site. The rule above already keeps managers to their sites.
 */
export const ownInvoicesOnAnySite = ({
  accessKey,
  accessResult,
  req,
}: {
  accessKey: string;
  accessResult: boolean | Where;
  req: PayloadRequest;
}): boolean | Where => (accessKey === "read" ? readableInvoices(req) : accessResult);

export const COMMERCE_GROUP = "Ventes";
