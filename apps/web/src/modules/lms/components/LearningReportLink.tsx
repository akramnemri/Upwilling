import Link from "next/link";
import type { ServerProps } from "payload";

import { LEARNING_REPORT_PATH } from "../learning/admin";
import { canReadLearningReport } from "../services/learning-report";

/* eslint-disable better-tailwindcss/no-unknown-classes -- Payload's own classes: the link looks like the others. */

/** The screen's entry in the admin menu, for those who may read it (Task 9.1). */
export async function LearningReportLink({ user }: ServerProps) {
  return (await canReadLearningReport(user)) ? (
    <Link className="nav__link" href={LEARNING_REPORT_PATH} prefetch={false}>
      <span className="nav__link-label">Suivi des cours</span>
    </Link>
  ) : null;
}
