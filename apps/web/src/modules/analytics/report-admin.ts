import type { Config } from "payload";

import { REPORT_VIEW_PATH } from "./report-path";

/** The audience report and its menu entry, for `admin.components` (Task 5.8b). Payload loads them by path. */
export const audienceReportAdmin = {
  afterNavLinks: ["/modules/analytics/components/AudienceReportLink#AudienceReportLink"],
  views: {
    audienceReport: {
      Component: "/modules/analytics/components/AudienceReport#AudienceReport",
      path: REPORT_VIEW_PATH,
      exact: true,
      meta: { title: "Mesure d’audience" },
    },
  },
} satisfies NonNullable<NonNullable<Config["admin"]>["components"]>;
