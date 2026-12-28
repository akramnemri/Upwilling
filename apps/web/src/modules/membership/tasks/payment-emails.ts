import type { EmailContent } from "../../notifications";
import type { ReceiptKind } from "../receipts/receipt-content";

const BY_KIND: Readonly<Record<ReceiptKind, { thanks: string; again: string; link?: string }>> = {
  membership: {
    thanks: "Merci pour votre adhésion : votre paiement est bien reçu.",
    again: "Vous pouvez aussi le télécharger depuis votre compte.",
    link: "Voir mon adhésion",
  },
  // Donors have no account (ADR-031): this email is their only copy.
  donation: {
    thanks: "Merci pour votre don : votre paiement est bien reçu.",
    again: "Gardez cet e-mail : ce reçu n’est pas disponible sur le site.",
  },
};

/** French copy of the emails that follow a payment (Task 5.5 PR B), to be validated by the PO. */
export function receiptEmail(facts: {
  siteName: string;
  number: string;
  kind: ReceiptKind;
  /** The page of the account where the receipt can be downloaded, if there is one. */
  url: string | null;
}): EmailContent {
  const { thanks, again, link } = BY_KIND[facts.kind];
  return {
    subject: `Votre reçu n° ${facts.number} — ${facts.siteName}`,
    intro: [thanks, `Vous trouverez votre reçu de paiement en pièce jointe. ${again}`],
    ...(link === undefined || facts.url === null ? {} : { link: { label: link, url: facts.url } }),
    outro: ["Ce reçu de paiement n’est pas un reçu fiscal."],
  };
}

export function refundEmail(facts: {
  siteName: string;
  /** « 30 € » */
  amount: string;
  orderReference: string;
}): EmailContent {
  return {
    subject: `Votre paiement est à rembourser — ${facts.siteName}`,
    intro: [
      `Nous avons reçu votre paiement de ${facts.amount} (référence ${facts.orderReference}).`,
      "Il n’a ouvert ni prolongé aucune adhésion : vous en aviez déjà une pour cette période, ou votre compte a été supprimé.",
      "L’association doit vous le rembourser. Ce message n’est pas un reçu d’adhésion.",
    ],
    outro: [
      "Sans nouvelles de l’association, contactez-la depuis son site en indiquant cette référence.",
    ],
  };
}
