import {
  type CollectionBeforeChangeHook,
  type PayloadRequest,
  type TextFieldSingleValidation,
  ValidationError,
} from "payload";

import type { News, Page } from "../../../payload-types";
import { pageSlugProblem } from "../page-rules";

/** The collections whose documents have an address, and what is said when it is taken. */
const DUPLICATE_ADDRESS_MESSAGES = {
  pages: "Adresse déjà prise par une autre page.",
  news: "Adresse déjà prise par une autre actualité.",
} as const;
type AddressedCollection = keyof typeof DUPLICATE_ADDRESS_MESSAGES;

const tenantIdOf = (tenant: Page["tenant"]): number | null =>
  typeof tenant === "object" ? (tenant?.id ?? null) : (tenant ?? null);

/** Format and reserved addresses, checked when the page is published. */
export const validatePageAddress: TextFieldSingleValidation = (value) =>
  pageSlugProblem(value) ?? true;

async function addressIsTaken(
  req: PayloadRequest,
  collection: AddressedCollection,
  page: { id: number | undefined; tenantId: number; slug: string },
): Promise<boolean> {
  // Counted as the system: only the yes/no answer leaves this function, about the editor's own site.
  const { totalDocs } = await req.payload.count({
    collection,
    where: {
      and: [
        { tenant: { equals: page.tenantId } },
        { slug: { equals: page.slug } },
        ...(page.id === undefined ? [] : [{ id: { not_equals: page.id } }]),
      ],
    },
    overrideAccess: true,
    req,
  });
  return totalDocs > 0;
}

/**
 * Two pages, or two news articles, of a site cannot share an address. The unique index refuses it, but Payload
 * reports that as an invalid `tenant`, which nobody understands: this says it in French, on the address field. The
 * index stays the guard against two saves at the same moment. Draft saves of an existing document never reach the
 * index, so they pass here too: the check waits for the publication.
 */
const refuseDuplicateAddressIn =
  (collection: AddressedCollection): CollectionBeforeChangeHook<Page | News> =>
  async ({ data, operation, originalDoc, req }) => {
    if (operation !== "create" && data._status !== "published") {
      return data;
    }
    const slug = data.slug ?? originalDoc?.slug;
    const tenantId = tenantIdOf(data.tenant ?? originalDoc?.tenant);
    if (typeof slug !== "string" || slug === "" || tenantId === null) {
      // Missing values: the fields' own validation says so.
      return data;
    }
    if (await addressIsTaken(req, collection, { id: originalDoc?.id, tenantId, slug })) {
      throw new ValidationError(
        { collection, errors: [{ message: DUPLICATE_ADDRESS_MESSAGES[collection], path: "slug" }] },
        req.t,
      );
    }
    return data;
  };

export const refuseDuplicateAddress = refuseDuplicateAddressIn("pages");
export const refuseDuplicateNewsAddress = refuseDuplicateAddressIn("news");
