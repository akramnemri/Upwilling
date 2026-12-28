import { APIError, type CollectionBeforeChangeHook, type CollectionSlug } from "payload";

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
 * For collections with one document per site (multi-tenant plugin, `isGlobal`): the database's unique index refuses a
 * second one, but Payload reports that as « Le champ suivant n'est pas valide : tenant », which nobody understands.
 * This check says `message` first. The unique index stays the guard against two creations at the same moment.
 *
 * Counted as the system (`overrideAccess`): the question is whether the site has its document at all, whoever may
 * read it; only the yes/no answer leaves the hook. Same request, so the count runs in the create's transaction.
 */
export function refuseSecondDocument(
  collection: CollectionSlug,
  message: string,
): CollectionBeforeChangeHook {
  return async ({ data, operation, req }) => {
    if (operation !== "create") {
      return data;
    }
    const tenantId = tenantIdOf(data.tenant);
    if (tenantId === null) {
      // No site: the plugin's own validation refuses it.
      return data;
    }
    const { totalDocs } = await req.payload.count({
      collection,
      where: { tenant: { equals: tenantId } },
      overrideAccess: true,
      req,
    });
    if (totalDocs > 0) {
      throw new APIError(message, 400, undefined, true);
    }
    return data;
  };
}
