import { APIError, type Access, type CollectionBeforeValidateHook, type Where } from "payload";

import { isContentStaff } from "../core";
import { siteIdOf, worksOnSite } from "../core/payload";
import { DOCUMENTS_SITE } from "./definitions";

/** What everybody may read. The checkbox is off by default: a new document is private. */
export const PUBLIC_DOCUMENTS: Where = { isPublic: { equals: true } };

/** Managers of the association (and super admins): an editor may be a volunteer (provisional, for the PO). */
export const documentsManager: Access = ({ req }) => worksOnSite(req, DOCUMENTS_SITE, "manager");

/**
 * Managers read everything; visitors, trainers and public accounts read what is public. Other staff are refused, which
 * also hides the collection from their admin menu: on the site they read the public documents like any visitor.
 */
export const publicOrDocumentsManager: Access = (args) =>
  isContentStaff(args.req.user) ? documentsManager(args) : PUBLIC_DOCUMENTS;

export const OTHER_SITE_MESSAGE =
  "Les documents officiels appartiennent au site de l’association. Choisissez ce site dans le menu « Site », puis recommencez.";

/** A super admin works on every site: this keeps them from filing a document under the academy. */
export const refuseOtherSites: CollectionBeforeValidateHook = async ({
  data,
  originalDoc,
  req,
}) => {
  const tenant: unknown = data?.tenant ?? (originalDoc as { tenant?: unknown } | undefined)?.tenant;
  const id = typeof tenant === "object" && tenant !== null && "id" in tenant ? tenant.id : tenant;
  // No site at all: the multi-tenant plugin's own validation refuses it.
  if (id !== undefined && id !== null && Number(id) !== (await siteIdOf(req, DOCUMENTS_SITE))) {
    throw new APIError(OTHER_SITE_MESSAGE, 400, undefined, true);
  }
  return data;
};
