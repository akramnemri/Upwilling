import type { EmailContent } from "../../notifications";
import type { ReviewKind } from "../review/definitions";

/** The steps somebody is told about. */
const ANNOUNCED = ["submitted", "changesRequested", "published"] as const satisfies ReviewKind[];
export type AnnouncedStep = (typeof ANNOUNCED)[number];
export const isAnnounced = (kind: ReviewKind): kind is AnnouncedStep =>
  ANNOUNCED.some((step) => step === kind);

export type ReviewEmailFacts = {
  siteName: string;
  course: string;
  /** The reason, when changes are requested. */
  message: string | null;
  url: string;
};

/** French copy of the review's emails (Task 8.4), to be validated by the PO. */
export function reviewEmail(kind: AnnouncedStep, facts: ReviewEmailFacts): EmailContent {
  const { siteName, course, message, url } = facts;
  const link = { label: "Ouvrir le cours", url };
  switch (kind) {
    case "submitted":
      return {
        subject: `Cours à relire : « ${course} » — ${siteName}`,
        intro: [
          `Le cours « ${course} » attend votre relecture.`,
          "Relisez-le, puis publiez-le ou demandez des modifications. En attendant, la personne qui l’a préparé ne peut pas le modifier.",
        ],
        link,
        outro: [],
      };
    case "changesRequested":
      return {
        subject: `Modifications demandées : « ${course} » — ${siteName}`,
        intro: [
          `L’académie a relu le cours « ${course} » et vous demande des modifications :`,
          ...(message ?? "").split("\n").filter((line) => line.trim() !== ""),
        ],
        link,
        outro: ["Une fois le cours corrigé, envoyez-le de nouveau en relecture."],
      };
    case "published":
      return {
        subject: `Cours publié : « ${course} » — ${siteName}`,
        intro: [`L’académie a relu et publié le cours « ${course} ». Merci pour votre travail.`],
        link,
        outro: [
          "Vous pouvez toujours le modifier : la version en ligne ne change pas avant une nouvelle publication.",
        ],
      };
  }
}
