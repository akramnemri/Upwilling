import type { EmailContent } from "../../notifications";
import { formatEuros } from "../price";
import { formatSessionDates } from "../sessions/session-dates";
import type { CompanyOrderMessage } from "./queue-seat-notification";

/** What the emails say about an order: no name, of the buyer or of the participants. */
export type CompanyOrderEmailFacts = {
  siteName: string;
  training: string;
  startsAt: Date;
  endsAt: Date;
  location: string;
  seats: number;
  totalCents: number;
  vatNote: string;
  orderReference: string;
  /** The order's page on the academy site. */
  url: string;
};

/** French copy of the emails to a company that ordered seats (Task 7.1), to be validated by the PO. */
export function companyOrderEmail(
  message: CompanyOrderMessage,
  facts: CompanyOrderEmailFacts,
): EmailContent {
  const { siteName, seats, orderReference } = facts;
  const session = `Formation « ${facts.training} », ${formatSessionDates(facts.startsAt, facts.endsAt)}. Lieu : ${facts.location}.`;
  const total = formatEuros(facts.totalCents);
  const link = { label: "Voir ma commande", url: facts.url };
  const places = seats === 1 ? "1 place" : `${String(seats)} places`;
  const toRefund = [
    `Votre paiement de ${total} (référence ${orderReference}) doit vous être remboursé par l’académie.`,
  ];
  const noNews =
    "Sans nouvelles de l’académie, contactez-la depuis son site en indiquant cette référence.";

  switch (message) {
    case "confirmed":
      return {
        subject: `Votre commande est confirmée — ${siteName}`,
        intro: [
          `Nous avons bien reçu votre paiement : ${places} ${seats === 1 ? "est confirmée" : "sont confirmées"}.`,
          session,
          `Montant payé : ${total}. ${facts.vatNote}. Référence : ${orderReference}.`,
        ],
        link,
        outro: [
          "Nous n’avons rien envoyé aux personnes inscrites : prévenez-les vous-même.",
          "Ce message n’est pas une facture : elle vous parvient dans un autre e-mail.",
        ],
      };
    case "seatsLost":
      return {
        subject: `Votre paiement est à rembourser — ${siteName}`,
        intro: [
          "Nous avons reçu votre paiement, mais les places n’étaient plus réservées : aucune place n’est confirmée.",
          session,
          ...toRefund,
        ],
        link,
        outro: [noNews],
      };
    case "sessionCancelled":
      return {
        subject: `Session annulée — ${siteName}`,
        intro: [
          "Nous sommes désolés : cette session est annulée, et votre commande aussi. Ne la payez pas.",
          session,
        ],
        link,
        outro: [],
      };
    case "sessionCancelledToRefund":
      return {
        subject: `Session annulée, votre paiement est à rembourser — ${siteName}`,
        intro: [
          `Nous sommes désolés : cette session est annulée. ${seats === 1 ? "Votre place l’est" : `Vos ${places} le sont`} aussi.`,
          session,
          ...toRefund,
        ],
        link,
        outro: ["Prévenez les personnes inscrites : nous ne leur avons rien envoyé.", noNews],
      };
  }
}
