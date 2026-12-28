import Link from "next/link";
import type { ServerProps } from "payload";

import { REPORT_PATH } from "../report-path";
import { canReadReport } from "../services/audience-report";

/* eslint-disable better-tailwindcss/no-unknown-classes -- Payload's own classes: the link looks like the others. */

/** The report's entry in the admin menu, for those who may read it (Task 5.8b). */
export function AudienceReportLink({ user }: ServerProps) {
  return canReadReport(user) ? (
    <Link className="nav__link" href={REPORT_PATH} prefetch={false}>
      <span className="nav__link-label">Mesure d’audience</span>
    </Link>
  ) : null;
}
