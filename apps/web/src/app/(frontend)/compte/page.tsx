import { Alert, Link, Stack, SubmitButton, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getPayloadClient } from "../../../lib/payload-client";
import { CATALOG_SITE, COMPANY_ORDERS_PATH, RESERVATIONS_PATH } from "../../../modules/catalog";
import {
  ACCOUNT_PATHS,
  currentSiteFeatures,
  currentUser,
  logOutAction,
  requireSite,
} from "../../../modules/core/server";
import { COURSES_PATH, LMS_SITE } from "../../../modules/lms";
import { MEMBERSHIP_SITE, OWN_MEMBERSHIP_PATH } from "../../../modules/membership";
import { ACCOUNT_ROBOTS, AccountShell } from "./account-shell";

// Personal: rendered per request, for the logged-in account only.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mon compte", robots: ACCOUNT_ROBOTS };

/** The account page (Task 3.4b): who is logged in, and logout. Profile and orders come with later tasks. */
export default async function AccountPage() {
  const tenant = await requireSite();
  const user = await currentUser(await getPayloadClient());
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const hasCourses = tenant === LMS_SITE && (await currentSiteFeatures(tenant)).onlineCourses;

  return (
    <AccountShell tenant={tenant} title="Mon compte">
      <Text>
        Vous êtes connecté avec l’adresse <strong>{user.email}</strong>.
      </Text>
      {hasCourses && (
        <Text>
          <Link href={COURSES_PATH}>Mes formations</Link>
        </Text>
      )}
      {tenant === CATALOG_SITE && (
        <>
          <Text>
            <Link href={RESERVATIONS_PATH}>Mes réservations</Link>
          </Text>
          <Text>
            <Link href={COMPANY_ORDERS_PATH}>Commandes de mon entreprise</Link>
          </Text>
        </>
      )}
      {tenant === MEMBERSHIP_SITE && (
        <Text>
          <Link href={OWN_MEMBERSHIP_PATH}>Mon adhésion</Link>
        </Text>
      )}
      {/* PLACEHOLDER — wording to be written and validated by the PO (Task 3.4, decision Q5; legal content). */}
      <Alert tone="info" title="Un compte commun aux deux sites (texte provisoire)">
        Ce compte vous permet de vous connecter sur le site d’UpWilling Académie et sur celui de
        l’association Career Boost. Ce texte sera complété avant l’ouverture des comptes au public.
      </Alert>
      <form action={logOutAction}>
        <Stack gap="4" align="start">
          <SubmitButton variant="secondary" pendingLabel="Déconnexion en cours">
            Me déconnecter
          </SubmitButton>
        </Stack>
      </form>
    </AccountShell>
  );
}
