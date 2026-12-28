import { Alert, Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { getPayloadClient } from "../../../../../lib/payload-client";
import { FEATURE_COPY } from "../../../../../modules/core";
import {
  ACCOUNT_PATHS,
  currentSiteFeatures,
  currentUser,
} from "../../../../../modules/core/server";
import { ClaimCourseForm, requireLmsSite } from "../../../../../modules/lms/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../../account-shell";

// Personal: rendered per request.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ouvrir mon accès à un cours",
  robots: ACCOUNT_ROBOTS,
  // The address holds the link's secret.
  referrer: "no-referrer",
};

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>;

/** Where the personal link of an online course leads (Task 8.2): `/compte/cours/acces?token=…`. */
export default async function ClaimCoursePage({ searchParams }: Props) {
  const tenant = await requireLmsSite();
  const { token } = await searchParams;
  const { onlineCourses } = await currentSiteFeatures(tenant);
  const user = await currentUser(await getPayloadClient());
  return (
    <AccountShell tenant={tenant} title="Ouvrir mon accès à un cours">
      {!onlineCourses ? (
        <Alert tone="info">{FEATURE_COPY.onlineCourses.offMessage}</Alert>
      ) : typeof token !== "string" || token === "" ? (
        <Alert tone="danger" title="Lien incomplet">
          Ouvrez le lien tel qu’il figure dans l’e-mail reçu.
        </Alert>
      ) : user === null ? (
        <Alert tone="info" title="Connectez-vous d’abord">
          <Link href={ACCOUNT_PATHS.login}>Connectez-vous</Link> avec l’adresse qui a reçu l’e-mail,
          ou <Link href={ACCOUNT_PATHS.signUp}>créez un compte</Link> avec elle. Ouvrez ensuite de
          nouveau le lien reçu.
        </Alert>
      ) : (
        <>
          <Text>
            Vous êtes connecté avec l’adresse <strong>{user.email}</strong>.
          </Text>
          <ClaimCourseForm token={token} />
        </>
      )}
    </AccountShell>
  );
}
