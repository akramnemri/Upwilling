import { Alert, Link } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { ACCOUNT_PATHS, requireSite, ResetPasswordForm } from "../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Nouveau mot de passe", robots: ACCOUNT_ROBOTS };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The page the reset email links to (Task 3.4c): `/compte/nouveau-mot-de-passe?token=…`. */
export default async function ResetPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const tenant = await requireSite();
  const { token } = await searchParams;
  return (
    <AccountShell tenant={tenant} title="Nouveau mot de passe">
      {typeof token === "string" && token !== "" ? (
        <ResetPasswordForm token={token} />
      ) : (
        <Alert tone="danger" title="Lien incomplet">
          Ouvrez le lien tel qu’il figure dans l’e-mail reçu, ou{" "}
          <Link href={ACCOUNT_PATHS.forgotPassword}>demandez un nouveau lien</Link>.
        </Alert>
      )}
    </AccountShell>
  );
}
