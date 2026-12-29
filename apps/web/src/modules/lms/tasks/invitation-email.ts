import type { EmailContent } from "../../notifications";
import { formatMoment } from "../../catalog";

export type InvitationFacts = {
  siteName: string;
  course: string;
  startsAt: Date;
  endsAt: Date | null;
  linkExpiresAt: Date;
  /** « order »: the person did not ask for anything, their company did. */
  fromCompany: boolean;
  url: string;
};

/** French copy of the invitation to a course (Task 8.2), to be validated by the PO. */
export function invitationEmail(facts: InvitationFacts, now: Date = new Date()): EmailContent {
  const { siteName, course, startsAt, endsAt, linkExpiresAt, fromCompany, url } = facts;
  const start = startsAt > now ? ` à partir du ${formatMoment(startsAt)}` : "";
  const end = endsAt === null ? "" : ` jusqu’au ${formatMoment(endsAt)}`;
  const period =
    start === "" && end === "" ? [] : [`Vous pourrez le suivre${start}${end} (heure de Paris).`];
  return {
    subject: `Votre accès au cours « ${course} » — ${siteName}`,
    intro: [
      fromCompany
        ? `Une entreprise vous a inscrit à une formation, qui comprend le cours en ligne « ${course} ».`
        : `L’académie vous donne accès au cours en ligne « ${course} ».`,
      ...period,
      "Pour ouvrir votre accès, ouvrez ce lien, puis connectez-vous avec cette adresse e-mail, ou créez un compte avec elle.",
    ],
    link: { label: "Ouvrir mon accès", url },
    outro: [
      `Ce lien est personnel. Il fonctionne une seule fois, jusqu’au ${formatMoment(linkExpiresAt)}.`,
      "Si ce message ne vous concerne pas, ignorez-le : aucun accès ne sera ouvert.",
    ],
  };
}
