import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

import { isSuperAdmin, siteIdsWithRole, type TenantSlug } from "../../core";
import { type Counted, type ReportTable, toReportTable } from "../report";
import { sqlClient } from "./sql-client";

type MaybeUser = Parameters<typeof isSuperAdmin>[0];

export type ReportSite = { id: number; name: string; slug: TenantSlug };
export type AudienceReport = { pages: ReportTable; referrers: ReportTable };

/** Who may read the report: super admins, and managers for their own sites. */
export const canReadReport = (user: MaybeUser): boolean =>
  isSuperAdmin(user) || siteIdsWithRole(user, "manager").length > 0;

/** The sites whose figures `user` may read; none for anyone else. The page offers these only, and reads no other. */
export async function findReportSites(payload: Payload, user: MaybeUser): Promise<ReportSite[]> {
  if (!canReadReport(user)) {
    return [];
  }
  const { docs } = await payload.find({
    collection: "tenants",
    // Editors also see their sites here, hence the filter on the managers' ones.
    ...(isSuperAdmin(user) ? {} : { where: { id: { in: siteIdsWithRole(user, "manager") } } }),
    depth: 0,
    pagination: false,
    sort: "name",
    overrideAccess: false,
    user,
  });
  return docs.map(({ id, name, slug }) => ({ id, name, slug }));
}

/** One site's month (`2027-06`), already rounded. The caller has checked that the reader may see this site. */
export async function findAudienceReport(
  payload: Payload,
  site: ReportSite,
  month: string,
): Promise<AudienceReport> {
  const first = `${month}-01`;
  const read = async (query: ReturnType<typeof sql>): Promise<ReportTable> => {
    const { rows } = await sqlClient(payload).execute(query);
    return toReportTable(
      (rows as { name: string; views: string }[]).map(({ name, views }): Counted => ({
        name,
        views: Number(views),
      })),
    );
  };
  const [pages, referrers] = await Promise.all([
    read(sql`
      SELECT "path" AS "name", sum("views") AS "views" FROM "analytics_page_views"
      WHERE "tenant_id" = ${site.id} AND "day" >= ${first}::date
        AND "day" < ${first}::date + interval '1 month'
      GROUP BY "path"`),
    read(sql`
      SELECT "domain" AS "name", sum("views") AS "views" FROM "analytics_referrers"
      WHERE "tenant_id" = ${site.id} AND "day" >= ${first}::date
        AND "day" < ${first}::date + interval '1 month'
      GROUP BY "domain"`),
  ]);
  return { pages, referrers };
}
