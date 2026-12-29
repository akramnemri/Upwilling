import { Alert, Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getPayloadClient } from "../../../../../lib/payload-client";
import { FEATURE_COPY } from "../../../../../modules/core";
import {
  ACCOUNT_PATHS,
  currentSiteFeatures,
  currentUser,
} from "../../../../../modules/core/server";
import { CLAIM_LINK_PATH, COURSES_PATH } from "../../../../../modules/lms";
import { ClaimCourseForm, pendingLink, requireLmsSite } from "../../../../../modules/lms/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../../account-shell";

// Personal: rendered per request.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ouvrir mon accès à un cours",
  robots: ACCOUNT_ROBOTS,
};

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>;

/** Opens the access of the personal link the person followed (Task 8.2), before or after logging in (Task 8.3). */
export default async function ClaimCoursePage({ searchParams }: Props) {
  const tenant = await requireLmsSite();
  const { token } = await searchParams;
  if (typeof token === "string") {
    // Invitations sent before Task 8.3 lead here with their secret.
    redirect(`${CLAIM_LINK_PATH}?token=${encodeURIComponent(token)}`);
  }
  const { onlineCourses } = await currentSiteFeatures(tenant);
  const user = await currentUser(await getPayloadClient());
  return (
    <AccountShell tenant={tenant} title="Ouvrir mon accès à un cours">
      {!onlineCourses ? (
        <Alert tone="info">{FEATURE_COPY.onlineCourses.offMessage}</Alert>
      ) : (await pendingLink()) === null ? (
        <Alert tone="danger" title="Lien incomplet ou oublié">
          Ouvrez le lien tel qu’il figure dans l’e-mail reçu.
        </Alert>
      ) : user === null ? (
        <Alert tone="info" title="Connectez-vous d’abord">
          <Link href={ACCOUNT_PATHS.login}>Connectez-vous</Link> avec l’adresse qui a reçu l’e-mail,
          ou <Link href={ACCOUNT_PATHS.signUp}>créez un compte</Link> avec elle. Vous reviendrez ici
          après la connexion. Au bout de 24 heures, ou sur un autre appareil, ouvrez de nouveau le
          lien reçu.
        </Alert>
      ) : (
        <>
          <Text>
            Vous êtes connecté avec l’adresse <strong>{user.email}</strong>.
          </Text>
          <ClaimCourseForm />
        </>
      )}
      {onlineCourses && user !== null && (
        <Text>
          <Link href={COURSES_PATH}>Voir mes formations</Link>
        </Text>
      )}
    </AccountShell>
  );
}
