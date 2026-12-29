import type { PayloadRequest } from "payload";

import { USES_A_CODE } from "../company-orders/promo-codes";

/** Orders that hold a use of this code now (Task 7.2), of everybody or of one buyer. System read. */
export async function countCodeUses(
  req: PayloadRequest,
  promoCodeId: number,
  buyerId?: number,
): Promise<number> {
  const { totalDocs } = await req.payload.count({
    collection: "company-orders",
    where: {
      and: [
        { promoCode: { equals: promoCodeId } },
        { status: { in: [...USES_A_CODE] } },
        ...(buyerId === undefined ? [] : [{ buyer: { equals: buyerId } }]),
      ],
    },
    overrideAccess: true,
    req,
  });
  return totalDocs;
}
