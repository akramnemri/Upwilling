import type { Config } from "payload";

/** Where the screen is in the admin, below Payload's own `/admin`. */
const VIEW_PATH = "/suivi-cours";
export const LEARNING_REPORT_PATH = `/admin${VIEW_PATH}`;

/** How the courses are followed, and its menu entry, for `admin.components` (Task 9.1). Payload loads them by path. */
export const learningReportAdmin = {
  afterNavLinks: ["/modules/lms/components/LearningReportLink#LearningReportLink"],
  views: {
    learningReport: {
      Component: "/modules/lms/components/LearningReport#LearningReport",
      path: VIEW_PATH,
      exact: true,
      meta: { title: "Suivi des cours" },
    },
  },
} satisfies NonNullable<NonNullable<Config["admin"]>["components"]>;
