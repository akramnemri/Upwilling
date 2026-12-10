import { Alert, Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { getEnv } from "../../../../lib/env";
import { FEATURE_COPY } from "../../../../modules/core";
import {
  ACCOUNT_PATHS,
  getSiteFeatures,
  requireSite,
  SignUpForm,
  turnstileKeys,
} from "../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

export const metadata: Metadata = { title: "Créer un compte", robots: ACCOUNT_ROBOTS };

/**
 * Sign-up (Task 3.4b). One account for both sites. Rendered per request (the Host header); no `force-dynamic`,
 * which would switch off the data cache that holds the site's kill switches (Task 3.5c).
 */
export default async function SignUpPage() {
  const tenant = await requireSite();
  const features = await getSiteFeatures(tenant);
  if (!features.signUp) {
    return (
      <AccountShell tenant={tenant} title="Créer un compte">
        <Alert tone="info" title="Inscriptions fermées">
          {FEATURE_COPY.signUp.offMessage}
        </Alert>
        <Text>
          Déjà un compte ? <Link href={ACCOUNT_PATHS.login}>Me connecter</Link>
        </Text>
      </AccountShell>
    );
  }
  return (
    <AccountShell tenant={tenant} title="Créer un compte">
      <Text>
        Un seul compte vous sert sur le site d’UpWilling Académie et sur celui de Career Boost.
      </Text>
      <SignUpForm turnstileSiteKey={turnstileKeys(getEnv()).siteKey} />
      <Text>
        Déjà un compte ? <Link href={ACCOUNT_PATHS.login}>Me connecter</Link>
      </Text>
    </AccountShell>
  );
}
