import { Alert, Link } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { ACCOUNT_PATHS, requireSite, VerifyEmailForm } from "../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Confirmer mon adresse e-mail", robots: ACCOUNT_ROBOTS };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The page the verification email links to (Task 3.4b): `/compte/verification?token=…`. */
export default async function VerificationPage({ searchParams }: { searchParams: SearchParams }) {
  const tenant = await requireSite();
  const { token } = await searchParams;
  return (
    <AccountShell tenant={tenant} title="Confirmer mon adresse e-mail">
      {typeof token === "string" && token !== "" ? (
        <VerifyEmailForm token={token} />
      ) : (
        <Alert tone="danger" title="Lien incomplet">
          Ouvrez le lien tel qu’il figure dans l’e-mail reçu, ou{" "}
          <Link href={ACCOUNT_PATHS.signUp}>inscrivez-vous à nouveau</Link> pour en recevoir un
          nouveau.
        </Alert>
      )}
    </AccountShell>
  );
}
