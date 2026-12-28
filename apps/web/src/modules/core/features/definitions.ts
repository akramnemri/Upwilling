/**
 * Per-site kill switches (01_ARCHITECTURE.md §10.7, Task 3.5c). Each switch is a checkbox in the site's settings
 * (« Réglages du site » → « Interrupteurs »), on by default. When one is off, the site shows a French message in
 * place of the feature. More switches join with their features (checkout, membership, donations, forms).
 *
 * Fail-open (plan D5): a missing settings document or a missing value means « on ». Kept free of Payload and
 * Next.js imports, so the collection config, the pages and the tests can all use it.
 */

export const SITE_FEATURES = ["signUp", "demoSection", "forms", "seatBooking"] as const;

export type SiteFeature = (typeof SITE_FEATURES)[number];

export type SiteFeatures = Readonly<Record<SiteFeature, boolean>>;

/** Every feature on: the value used when a site's settings cannot be read (fail-open). */
export const ALL_FEATURES_ON: SiteFeatures = Object.freeze({
  signUp: true,
  demoSection: true,
  forms: true,
  seatBooking: true,
});

/** Admin labels and what visitors read when the feature is off (copy to be validated by the PO). */
export const FEATURE_COPY: Readonly<Record<SiteFeature, { label: string; offMessage: string }>> = {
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
};

/** The `features` group of a site-settings document, as Payload returns it (values may be null or absent). */
export type StoredFeatures = Partial<Record<SiteFeature, boolean | null>> | null | undefined;

/** Reads the switches of one settings document; anything not explicitly `false` is on. */
export function featuresFromSettings(stored: StoredFeatures): SiteFeatures {
  return {
    signUp: stored?.signUp !== false,
    demoSection: stored?.demoSection !== false,
    forms: stored?.forms !== false,
    seatBooking: stored?.seatBooking !== false,
  };
}
