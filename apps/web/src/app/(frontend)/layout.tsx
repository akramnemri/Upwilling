import "./globals.css";

import { fontVariables } from "@upwilling/design-system/fonts";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { type ReactNode, Suspense } from "react";

import { getEnv } from "../../lib/env";
import { PageViewCounter } from "../../modules/analytics";
import { brandForHost, buildSiteMetadata } from "../../modules/content";
import { requestedSite } from "../../modules/content/server";
import { resolveHost } from "../../modules/core";
import { getSiteFeatures } from "../../modules/core/server";
import styles from "./layout.module.css";

export async function generateMetadata(): Promise<Metadata> {
  return buildSiteMetadata(await requestedSite());
}

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const brand = brandForHost(resolveHost((await headers()).get("host"), getEnv().DEPLOY_ENV));

  return (
    // `data-brand` selects the brand's block in tokens.css: every `--uw-color-*` variable depends on it.
    // `fontVariables` defines the self-hosted fonts the `--uw-font-family-*` tokens read.
    <html lang="fr" data-brand={brand} className={fontVariables}>
      <body className={styles.body}>
        {children}
        {/* Apart from the page, which never waits for the settings to be read. */}
        <Suspense fallback={null}>
          <PageViews />
        </Suspense>
      </body>
    </html>
  );
}

/** Counts the page views of a site that turned « Mesure d'audience » on (Task 5.8b); nothing otherwise. */
async function PageViews() {
  const site = await requestedSite();
  if (site === null || !(await getSiteFeatures(site.target.tenant)).audienceMeasurement) {
    return null;
  }
  return <PageViewCounter />;
}
