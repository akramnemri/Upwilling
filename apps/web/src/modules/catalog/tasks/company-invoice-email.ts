import { formatDay, type Day } from "../../commerce";
import type { InvoiceKind } from "../../commerce/server";
import type { EmailContent } from "../../notifications";

export type InvoiceEmailFacts = {
  siteName: string;
  kind: InvoiceKind;
  number: string;
  specimen: boolean;
  orderReference: string;
  /** Money was received for this document. */
  paid: boolean;
  /** The days of an order still waiting for its transfer; null otherwise. */
  transfer: { dueOn: Day; heldUntil: Day } | null;
  /** The order's page on the academy site. */
  url: string;
};

function introOf({ kind, paid, transfer }: InvoiceEmailFacts): string[] {
  if (kind === "invoice") {
    if (paid) {
      return ["Vous trouverez votre facture en pièce jointe. Elle est déjà payée."];
    }
    return [
      "Vous trouverez votre facture en pièce jointe, avec les coordonnées bancaires de l’académie. Indiquez son numéro dans votre virement.",
      // Paid, cancelled or late by the time this leaves: the order's page says so.
      ...(transfer === null
        ? []
        : [
            `Payez au plus tard le ${formatDay(transfer.dueOn)}. Vos places sont gardées jusqu’au ${formatDay(transfer.heldUntil)} : sans paiement reçu à cette date, votre commande est annulée. Elles sont confirmées quand l’académie a reçu le virement.`,
          ]),
    ];
  }
  const cancelled =
    "Votre commande est annulée : vous trouverez en pièce jointe l’avoir qui annule votre facture.";
  return paid
    ? [`${cancelled} L’académie doit vous rembourser cette somme.`]
    : [
        `${cancelled} Vous n’avez rien à payer, et vos places ne sont plus réservées.`,
        "Si votre virement est déjà parti, contactez l’académie depuis son site en indiquant la référence ci-dessous.",
      ];
}

/** French copy of the email that brings an invoice or a credit note (Task 7.4), to be validated by the PO. */
export function companyInvoiceEmail(facts: InvoiceEmailFacts): EmailContent {
  const subject =
    facts.kind === "credit_note"
      ? "Votre avoir"
      : facts.paid
        ? "Votre facture"
        : "Votre facture à payer";
  return {
    subject: `${subject} n° ${facts.number} — ${facts.siteName}`,
    intro: [
      ...introOf(facts),
      `Ce document est aussi sur la page de votre commande. Référence : ${facts.orderReference}.`,
    ],
    link: { label: "Voir ma commande", url: facts.url },
    outro: facts.specimen ? ["Ce document est un spécimen : il n’a aucune valeur."] : [],
  };
}
