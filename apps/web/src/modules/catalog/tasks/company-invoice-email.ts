import type { InvoiceKind } from "../../commerce/server";
import type { EmailContent } from "../../notifications";

const BY_KIND: Readonly<Record<InvoiceKind, { subject: string; intro: string }>> = {
  invoice: {
    subject: "Votre facture",
    intro: "Vous trouverez votre facture en pièce jointe. Elle est déjà payée.",
  },
  credit_note: {
    subject: "Votre avoir",
    intro:
      "Votre commande est annulée : vous trouverez en pièce jointe l’avoir qui annule votre facture. L’académie doit vous rembourser cette somme.",
  },
};

/** French copy of the email that brings an invoice or a credit note (Task 7.4), to be validated by the PO. */
export function companyInvoiceEmail(facts: {
  siteName: string;
  kind: InvoiceKind;
  number: string;
  specimen: boolean;
  orderReference: string;
  /** The order's page on the academy site. */
  url: string;
}): EmailContent {
  const { subject, intro } = BY_KIND[facts.kind];
  return {
    subject: `${subject} n° ${facts.number} — ${facts.siteName}`,
    intro: [
      intro,
      `Ce document est aussi sur la page de votre commande. Référence : ${facts.orderReference}.`,
    ],
    link: { label: "Voir ma commande", url: facts.url },
    outro: facts.specimen ? ["Ce document est un spécimen : il n’a aucune valeur."] : [],
  };
}
