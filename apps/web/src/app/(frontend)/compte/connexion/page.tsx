import { Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getPayloadClient } from "../../../../lib/payload-client";
import {
  ACCOUNT_PATHS,
  currentUser,
  LogInForm,
  requireSite,
} from "../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Connexion", robots: ACCOUNT_ROBOTS };

/** Login (Task 3.4b). Someone already logged in (on either site) goes straight to their account. */
export default async function LogInPage() {
  const tenant = await requireSite();
  if ((await currentUser(await getPayloadClient())) !== null) {
    redirect(ACCOUNT_PATHS.account);
  }
  return (
    <AccountShell tenant={tenant} title="Connexion">
      <LogInForm />
      <Text>
        Pas encore de compte ? <Link href={ACCOUNT_PATHS.signUp}>Créer un compte</Link>
      </Text>
    </AccountShell>
  );
}
