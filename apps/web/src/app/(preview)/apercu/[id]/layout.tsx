import "../../../(frontend)/globals.css";

import { fontVariables } from "@upwilling/design-system/fonts";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import styles from "../../../(frontend)/layout.module.css";
import { requestedPreview } from "../../preview-request";

export const metadata: Metadata = {
  title: "Aperçu de la page",
  robots: { index: false, follow: false },
};

/**
 * Root layout of the previews (Task 5.1): the public sites take their brand from the host, a preview (on the admin
 * host) from the page's own site. The page itself answers "not found" when there is nothing to show.
 */
export default async function PreviewLayout({
  children,
  params,
}: Readonly<{ children: ReactNode; params: Promise<{ id: string }> }>) {
  const preview = await requestedPreview((await params).id);
  return (
    <html lang="fr" data-brand={preview?.site ?? "upwilling"} className={fontVariables}>
      <body className={styles.body}>{children}</body>
    </html>
  );
}
