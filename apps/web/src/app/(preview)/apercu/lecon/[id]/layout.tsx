import "../../../../(frontend)/globals.css";

import { fontVariables } from "@upwilling/design-system/fonts";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import styles from "../../../../(frontend)/layout.module.css";
import { LMS_SITE } from "../../../../../modules/lms";

export const metadata: Metadata = {
  title: "Aperçu de la leçon",
  robots: { index: false, follow: false },
};

/** Root layout of the lesson previews (Task 8.1): always the academy's brand. */
export default function LessonPreviewLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="fr" data-brand={LMS_SITE} className={fontVariables}>
      <body className={styles.body}>{children}</body>
    </html>
  );
}
