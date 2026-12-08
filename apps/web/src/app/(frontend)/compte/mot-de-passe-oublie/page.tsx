import { Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { ACCOUNT_PATHS, ForgotPasswordForm, requireSite } from "../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mot de passe oublié", robots: ACCOUNT_ROBOTS };

/** « Forgot password » (Task 3.4c): asks for the address and sends a reset link through the queue. */
export default async function ForgotPasswordPage() {
  const tenant = await requireSite();
  return (
    <AccountShell tenant={tenant} title="Mot de passe oublié">
      <ForgotPasswordForm />
      <Text>
        <Link href={ACCOUNT_PATHS.login}>Retour à la connexion</Link>
      </Text>
    </AccountShell>
  );
}
