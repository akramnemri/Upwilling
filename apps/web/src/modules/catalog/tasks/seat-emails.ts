import type { EmailContent } from "../../notifications";
import { formatMoment, formatSessionDates } from "../sessions/session-dates";
import type { SeatMessage } from "./queue-seat-notification";

/** What the emails say about a session: public facts only, no name. */
export type SeatEmailFacts = {
  siteName: string;
  training: string;
  startsAt: Date;
  endsAt: Date;
  location: string;
  /** Set while a payment is awaited. */
  expiresAt: Date | null;
  /** « Mes réservations » on the academy site. */
  url: string;
};

/** French copy of the seat emails (Task 6.2), to be validated by the PO. */
export function seatEmail(message: SeatMessage, facts: SeatEmailFacts): EmailContent {
  const { siteName, training, url } = facts;
  const session = `Formation « ${training} », ${formatSessionDates(facts.startsAt, facts.endsAt)}. Lieu : ${facts.location}.`;
  const link = { label: "Voir mes réservations", url };
  const deadline = facts.expiresAt === null ? null : formatMoment(facts.expiresAt);
  const payment =
    deadline === null
      ? []
      : [
          `Elle vous est gardée jusqu’au ${deadline} (heure de Paris), en attente de paiement. Sans paiement à cette date, elle sera proposée à la personne suivante.`,
        ];
  const giveUp =
    "Si vous ne souhaitez plus participer, annulez votre réservation depuis cette page : une autre personne pourra en profiter.";

  switch (message) {
    case "held":
      return {
        subject: `Votre place est réservée, en attente de paiement — ${siteName}`,
        intro: ["Votre place est réservée.", session, ...payment],
        link,
        outro: [giveUp],
      };
    case "waitlisted":
      return {
        subject: `Vous êtes sur la liste d’attente — ${siteName}`,
        intro: [
          "Cette session est complète : vous êtes sur sa liste d’attente.",
          session,
          "Si une place se libère, elle est proposée dans l’ordre des demandes. Vous recevrez alors un e-mail.",
        ],
        link,
        outro: [giveUp],
      };
    case "offered":
      return {
        subject: `Une place s’est libérée pour vous — ${siteName}`,
        intro: ["Bonne nouvelle : une place s’est libérée pour vous.", session, ...payment],
        link,
        outro: [giveUp],
      };
    case "expired":
      return {
        subject: `Votre réservation a expiré — ${siteName}`,
        intro: [
          "Le délai de paiement est passé : votre réservation a expiré.",
          session,
          "Rien ne vous est demandé. Vous pouvez réserver de nouveau tant que la session est ouverte.",
        ],
        link,
        outro: [],
      };
    case "sessionCancelled":
      return {
        subject: `Session annulée — ${siteName}`,
        intro: [
          "Nous sommes désolés : cette session est annulée, et votre réservation aussi.",
          session,
        ],
        link,
        outro: [],
      };
  }
}
