import { Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { ACCOUNT_PATHS, requireSite, SignUpForm } from "../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Créer un compte", robots: ACCOUNT_ROBOTS };

/** Sign-up (Task 3.4b). One account for both sites. */
export default async function SignUpPage() {
  const tenant = await requireSite();
  return (
    <AccountShell tenant={tenant} title="Créer un compte">
      <Text>
        Un seul compte vous sert sur le site d’UpWilling Académie et sur celui de Career Boost.
      </Text>
      <SignUpForm />
      <Text>
        Déjà un compte ? <Link href={ACCOUNT_PATHS.login}>Me connecter</Link>
      </Text>
    </AccountShell>
  );
}
