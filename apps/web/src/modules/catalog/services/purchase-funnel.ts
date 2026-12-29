import type { Payload } from "payload";

import { countEvents, findViewsOf } from "../../analytics/server";
import { isSuperAdmin, siteIdsWithRole } from "../../core";
import { findTenantId } from "../../core/server";
import { CATALOG_PATH } from "../catalog-query";
import { CATALOG_SITE } from "../definitions";
import {
  FUNNEL_EVENTS,
  funnelByTraining,
  ofTraining,
  toFunnel,
  type Funnel,
  type TrainingLine,
} from "../funnel/report";

type MaybeUser = Parameters<typeof isSuperAdmin>[0];

/** Who may read the funnel: super admins and the academy's managers, as for the orders themselves. */
export const canReadPurchaseFunnel = async (user: MaybeUser): Promise<boolean> =>
  isSuperAdmin(user) ||
  // No role anywhere: no need to ask which site is the academy.
  (siteIdsWithRole(user, "manager").length > 0 &&
    siteIdsWithRole(user, "manager").includes(await findTenantId(CATALOG_SITE)));

export type FunnelTraining = { readonly id: number; readonly title: string; readonly slug: string };

/** Every training of the academy, drafts included: the choices of the screen, and the names of its lines. */
export async function findFunnelTrainings(payload: Payload): Promise<FunnelTraining[]> {
  const { docs } = await payload.find({
    collection: "trainings",
    where: { tenant: { equals: await findTenantId(CATALOG_SITE) } },
    select: { title: true, slug: true },
    sort: "title",
    depth: 0,
    pagination: false,
    // The caller has checked its reader (`canReadPurchaseFunnel`), who may read them all.
    overrideAccess: true,
  });
  return docs.map(({ id, title, slug }) => ({ id, title, slug }));
}

export type PurchaseFunnel = Funnel & {
  /**
   * Views of the trainings' pages, from the page counters: rounded, `null` for a few. Apart from the steps on purpose: no loss
   * is worked out from it (ADR-040).
   */
  readonly pageViews: number | null;
  readonly byTraining: readonly TrainingLine[];
};

/** One month (`2027-06`), of these trainings only when one is chosen. The caller has checked its reader. */
export async function findPurchaseFunnel(
  payload: Payload,
  month: string,
  trainings: readonly FunnelTraining[],
  chosen: FunnelTraining | null,
): Promise<PurchaseFunnel> {
  const tenantId = await findTenantId(CATALOG_SITE);
  const paths = (chosen === null ? trainings : [chosen]).map(
    ({ slug }) => `${CATALOG_PATH}/${slug}`,
  );
  const [events, pageViews] = await Promise.all([
    countEvents(payload, tenantId, month, FUNNEL_EVENTS),
    findViewsOf(payload, tenantId, month, paths),
  ]);
  return {
    ...toFunnel(chosen === null ? events : ofTraining(events, chosen.id)),
    pageViews,
    byTraining: chosen === null ? funnelByTraining(events) : [],
  };
}
