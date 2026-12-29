import { Alert, Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getPayloadClient } from "../../../../lib/payload-client";
import {
  ACCOUNT_PATHS,
  currentUser,
  LogInForm,
  PASSWORD_CHANGED_PARAM,
  pathAfterLogin,
  requireSite,
} from "../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Connexion", robots: ACCOUNT_ROBOTS };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Login (Task 3.4b). Someone already logged in goes straight to their account, or where they were going
 * (`pathAfterLogin`). After a password
 * reset (Task 3.4c) the page says the password was changed.
 */
export default async function LogInPage({ searchParams }: { searchParams: SearchParams }) {
  const tenant = await requireSite();
  const passwordChanged = (await searchParams)[PASSWORD_CHANGED_PARAM] !== undefined;
  if ((await currentUser(await getPayloadClient())) !== null) {
    redirect(await pathAfterLogin());
  }
  return (
    <AccountShell tenant={tenant} title="Connexion">
      {passwordChanged && (
        <Alert tone="success" title="Mot de passe modifié">
          Connectez-vous avec votre nouveau mot de passe. Vos autres sessions ont été fermées.
        </Alert>
      )}
      <LogInForm />
      <Text>
        <Link href={ACCOUNT_PATHS.forgotPassword}>Mot de passe oublié ?</Link>
      </Text>
      <Text>
        Pas encore de compte ? <Link href={ACCOUNT_PATHS.signUp}>Créer un compte</Link>
      </Text>
    </AccountShell>
  );
}
