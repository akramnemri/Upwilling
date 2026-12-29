/**
 * Per-site kill switches (01_ARCHITECTURE.md §10.7, Task 3.5c). Each switch is a checkbox in the site's settings
 * (« Réglages du site » → « Interrupteurs »). When one is off, the site shows a French message in place of the
 * feature, or does without it. More switches join with their features (checkout).
 *
 * `FEATURE_DEFAULTS` says, once per switch, what counts when nobody chose: see there. Kept free of Payload and
 * Next.js imports, so the collection config, the pages and the tests can all use it.
 */

export const SITE_FEATURES = [
  "signUp",
  "demoSection",
  "forms",
  "seatBooking",
  "audienceMeasurement",
  "membership",
  "donations",
  "companyOrders",
  "bankTransfers",
  "onlineCourses",
] as const;

export type SiteFeature = (typeof SITE_FEATURES)[number];

export type SiteFeatures = Readonly<Record<SiteFeature, boolean>>;

/**
 * What a switch is worth when nobody chose: value missing or null, no settings document, settings that cannot be read,
 * and the checkbox of a new document.
 *
 * - `true`, fail-open (plan D5): off only when explicitly `false`. For features a database blip must not close.
 * - `false`, off unless explicitly on: on only when explicitly `true`. For what must never start by itself, such as
 *   anything waiting for a decision or a signature (Task 5.8a).
 *
 * To add a switch of either kind: its name in `SITE_FEATURES`, its default here, its copy below, and a migration.
 */
export const FEATURE_DEFAULTS: SiteFeatures = Object.freeze({
  signUp: true,
  demoSection: true,
  forms: true,
  seatBooking: true,
  audienceMeasurement: false,
  membership: false,
  donations: false,
  companyOrders: false,
  bankTransfers: false,
  onlineCourses: false,
});

type FeatureCopy = {
  label: string;
  /** Shown under the checkbox, when the label is not enough. */
  help?: string;
  /** What visitors read when the feature is off. Absent when they would not notice. */
  offMessage?: string;
};

/** Texts of the switches (copy to be validated by the PO). */
export const FEATURE_COPY = {
  signUp: {
    label: "Inscriptions ouvertes",
    offMessage: "Les inscriptions sont momentanément fermées. Merci de réessayer plus tard.",
  },
  demoSection: {
    label: "Démonstration : bloc « Contact » de la page d’accueil",
    offMessage: "Cette rubrique est momentanément indisponible.",
  },
  forms: {
    label: "Formulaires ouverts (contact, candidature bénévole, formation en entreprise)",
    offMessage: "Ce formulaire est momentanément fermé. Merci de réessayer plus tard.",
  },
  seatBooking: {
    label: "Réservation de places en session (académie)",
    offMessage: "Les réservations sont momentanément fermées. Merci de réessayer plus tard.",
  },
  audienceMeasurement: {
    label: "Mesure d’audience",
    help:
      "Désactivée par défaut : rien n’est enregistré tant que la case n’est pas cochée. Compte les pages vues, " +
      "les messages, les candidatures, les dons reçus et les étapes des commandes d’entreprises, sans aucune donnée personnelle. À activer seulement après validation de la mesure " +
      "d’audience par la direction.",
  },
  membership: {
    label: "Adhésions ouvertes (association)",
    help:
      "Désactivée par défaut. À activer seulement quand les formules, les montants et le paiement en ligne sont validés " +
      "par l’association. Couper cette fonction ne touche ni aux adhésions en cours ni aux paiements déjà faits.",
    offMessage: "Les adhésions en ligne sont momentanément fermées. Merci de réessayer plus tard.",
  },
  donations: {
    label: "Dons ouverts (association)",
    help:
      "Désactivée par défaut. À activer seulement quand l’association et son conseil juridique ont validé la collecte de " +
      "dons en ligne. Couper cette fonction ne touche pas aux dons déjà payés.",
    offMessage: "Les dons en ligne sont momentanément fermés. Merci de réessayer plus tard.",
  },
  companyOrders: {
    label: "Commandes d’entreprises ouvertes (académie)",
    help:
      "Désactivée par défaut. À activer seulement quand les prix, la TVA et les conditions de vente sont validés par le " +
      "comptable et le juriste. Couper cette fonction ne touche ni aux commandes déjà payées ni aux pages de paiement déjà ouvertes.",
    offMessage:
      "Les commandes en ligne sont momentanément fermées. Merci de réessayer plus tard, ou de nous demander un devis.",
  },
  bankTransfers: {
    label: "Paiement des commandes d’entreprises par virement (académie)",
    help:
      "Désactivé par défaut, et sans effet si les commandes d’entreprises sont fermées. À activer seulement quand les délais de " +
      "paiement et la facture à payer sont validés par la direction et le comptable. Saisissez d’abord les coordonnées bancaires " +
      "dans « Réglages de vente ». Couper cette fonction ne touche pas aux virements déjà attendus.",
    offMessage: "Le paiement par virement est momentanément fermé. Payez par carte.",
  },
  onlineCourses: {
    label: "Cours en ligne ouverts aux apprenants (académie)",
    help:
      "Désactivée par défaut. À activer quand la durée des accès est validée par la direction. Tant qu’elle est coupée, " +
      "personne n’est invité et aucun apprenant ne lit de cours ; les accès déjà ouverts reviennent quand elle est rétablie.",
    offMessage: "Les cours en ligne sont momentanément fermés. Merci de réessayer plus tard.",
  },
} as const satisfies Readonly<Record<SiteFeature, FeatureCopy>>;

/** The `features` group of a site-settings document, as Payload returns it (values may be null or absent). */
export type StoredFeatures = Partial<Record<SiteFeature, boolean | null>> | null | undefined;

function isOn(feature: SiteFeature, stored: StoredFeatures): boolean {
  const value = stored?.[feature];
  return FEATURE_DEFAULTS[feature] ? value !== false : value === true;
}

/** Reads the switches of one settings document; `FEATURE_DEFAULTS` decides for anything but a stored true or false. */
export function featuresFromSettings(stored: StoredFeatures): SiteFeatures {
  return {
    signUp: isOn("signUp", stored),
    demoSection: isOn("demoSection", stored),
    forms: isOn("forms", stored),
    seatBooking: isOn("seatBooking", stored),
    audienceMeasurement: isOn("audienceMeasurement", stored),
    membership: isOn("membership", stored),
    donations: isOn("donations", stored),
    companyOrders: isOn("companyOrders", stored),
    bankTransfers: isOn("bankTransfers", stored),
    onlineCourses: isOn("onlineCourses", stored),
  };
}
