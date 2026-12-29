import type { Config } from "payload";

/** Where the screen is in the admin, below Payload's own `/admin`. */
const VIEW_PATH = "/parcours-achat";
export const PURCHASE_FUNNEL_PATH = `/admin${VIEW_PATH}`;

/** The purchase funnel and its menu entry, for `admin.components` (Task 7.5). Payload loads them by path. */
export const purchaseFunnelAdmin = {
  afterNavLinks: ["/modules/catalog/components/PurchaseFunnelLink#PurchaseFunnelLink"],
  views: {
    purchaseFunnel: {
      Component: "/modules/catalog/components/PurchaseFunnel#PurchaseFunnel",
      path: VIEW_PATH,
      exact: true,
      meta: { title: "Parcours d’achat" },
    },
  },
} satisfies NonNullable<NonNullable<Config["admin"]>["components"]>;
