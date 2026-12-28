import type { Access, Where } from "payload";

import { isSuperAdmin, siteIdsWithRole } from "../core";

/**
 * Who reads and follows up the messages of a site (Tasks 5.4, 6.3). Editors handle contact messages and applications;
 * company requests lead to quotes, so only the site's managers see them, like the seat reservations. The multi-tenant
 * plugin adds its own per-site condition on top.
 */
export const messageStaff: Access = ({ req }) => {
  if (isSuperAdmin(req.user)) {
    return true;
  }
  const edits = siteIdsWithRole(req.user, "editor");
  if (edits.length === 0) {
    return false;
  }
  const manages = siteIdsWithRole(req.user, "manager");
  const ordinary: Where = {
    and: [{ tenant: { in: edits } }, { kind: { not_equals: "inCompanyRequest" } }],
  };
  return manages.length === 0 ? ordinary : { or: [{ tenant: { in: manages } }, ordinary] };
};
