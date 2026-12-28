import { Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { requireMembershipSite } from "../../../../modules/membership/server";
import { FormPage } from "../../form-page";

export const metadata: Metadata = { title: "Merci", robots: { index: false, follow: false } };

/**
 * Where Stripe sends donors back (Task 5.6). Anybody can open this address, so it states nothing about a payment and shows no
 * name, amount or status. Still there when donations are closed: somebody may have just paid.
 */
export default async function DonationThanksPage() {
  const tenant = await requireMembershipSite();
  return (
    <FormPage tenant={tenant} title="Merci" intro="Merci de votre soutien à Career Boost.">
      <Text>
        Dès que Stripe nous aura confirmé le paiement, vous recevrez un e-mail avec votre reçu.
        Cette page n’est ni une preuve de paiement, ni un reçu.
      </Text>
      <Text>
        Une question sur votre don ? <Link href="/contact">Écrivez-nous</Link>.
      </Text>
    </FormPage>
  );
}
