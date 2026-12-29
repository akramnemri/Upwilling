import Link from "next/link";
import type { ServerProps } from "payload";

import { PURCHASE_FUNNEL_PATH } from "../funnel/admin";
import { canReadPurchaseFunnel } from "../services/purchase-funnel";

/* eslint-disable better-tailwindcss/no-unknown-classes -- Payload's own classes: the link looks like the others. */

/** The screen's entry in the admin menu, for those who may read it (Task 7.5). */
export async function PurchaseFunnelLink({ user }: ServerProps) {
  return (await canReadPurchaseFunnel(user)) ? (
    <Link className="nav__link" href={PURCHASE_FUNNEL_PATH} prefetch={false}>
      <span className="nav__link-label">Parcours d’achat</span>
    </Link>
  ) : null;
}
