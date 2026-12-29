import { formatDay, type Day } from "../../commerce";
import type { EmailContent } from "../../notifications";
import { formatEuros } from "../price";
import { formatSessionDates } from "../sessions/session-dates";
import type { CompanyOrderMessage } from "./queue-seat-notification";

/** Everything but the message to the academy itself. */
export type BuyerMessage = Exclude<CompanyOrderMessage, "transferToCheck">;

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
  /** The days of an order paid by transfer, whose invoice is there from the start; null for a card. */
  transfer: { dueOn: Day; heldUntil: Day } | null;
  /** The order's page on the academy site. */
  url: string;
};

/** French copy of the emails to a company that ordered seats (Task 7.1), to be validated by the PO. */
export function companyOrderEmail(
  message: BuyerMessage,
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
          "Prévenez les personnes inscrites de la date et du lieu : nous ne le faisons pas.",
          facts.transfer === null
            ? "Ce message n’est pas une facture : elle vous parvient dans un autre e-mail."
            : "La facture vous a été envoyée dans un autre e-mail, dès la commande.",
        ],
      };
    case "transferDueSoon":
    case "transferLate": {
      const { transfer } = facts;
      if (transfer === null) {
        throw new Error("a reminder is about a transfer");
      }
      const isLate = message === "transferLate";
      return {
        subject: `${isLate ? "Votre paiement est en retard" : "Votre facture est bientôt à payer"} — ${siteName}`,
        intro: [
          isLate
            ? `Nous n’avons pas encore enregistré votre virement de ${total}, attendu au plus tard le ${formatDay(transfer.dueOn)}.`
            : `Votre virement de ${total} est attendu au plus tard le ${formatDay(transfer.dueOn)}.`,
          session,
          `${seats === 1 ? "Votre place est gardée" : `Vos ${places} sont gardées`} jusqu’au ${formatDay(transfer.heldUntil)}. Sans paiement reçu à cette date, votre commande est annulée.`,
          "Les coordonnées bancaires de l’académie sont sur votre facture, avec le numéro à indiquer dans le virement.",
        ],
        link,
        outro: [
          `Si votre virement est déjà parti, vous n’avez rien à faire. Référence : ${orderReference}.`,
        ],
      };
    }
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
        outro: [
          "Prévenez les personnes inscrites de l’annulation : nous ne le faisons pas.",
          noNews,
        ],
      };
  }
}

/** To the academy, the day after the due day: its bank account may already have the money, and only a person can look. */
export function transferToCheckEmail(facts: {
  siteName: string;
  companyOrderId: number;
  totalCents: number;
  heldUntil: Day;
}): EmailContent {
  return {
    subject: `Virement à vérifier, commande n° ${String(facts.companyOrderId)} — ${facts.siteName}`,
    intro: [
      `Le virement de ${formatEuros(facts.totalCents)} de la commande d’entreprise n° ${String(facts.companyOrderId)} est en retard.`,
      `Vérifiez le compte bancaire. Si l’argent est arrivé, enregistrez-le depuis cette commande, dans l’administration (« Catalogue » → « Commandes d’entreprises »), au plus tard le ${formatDay(facts.heldUntil)}.`,
      "Après cette date, la commande est annulée et ses places sont libérées.",
    ],
    outro: ["Cet e-mail ne contient aucune donnée du client."],
  };
}
