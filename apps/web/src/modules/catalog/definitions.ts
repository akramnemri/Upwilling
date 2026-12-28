import type { TenantSlug } from "../core";

/**
 * Vocabulary of the training catalogue (Task 6.1; AC-01, AC-02): themes, levels and formats. Shared by the
 * collection, the URL filters and the pages, so it stays free of Payload and Next.js imports.
 *
 * PROVISIONAL until the PO validates it (docs/catalog.md): `value` is stored in the database, `urlValue` is what
 * visitors see in the address, `label` is what they read. Adding or removing a value needs a migration.
 */

/** The catalogue belongs to the academy: the association's hosts and staff have none. */
export const CATALOG_SITE: TenantSlug = "upwilling";

export type Choice<Value extends string = string> = {
  readonly value: Value;
  readonly urlValue: string;
  readonly label: string;
};

export const THEMES = [
  { value: "embeddedLinux", urlValue: "linux-embarque", label: "Linux embarqué" },
  { value: "buildSystems", urlValue: "yocto-buildroot", label: "Yocto et Buildroot" },
  { value: "realTime", urlValue: "temps-reel", label: "Systèmes temps réel" },
  { value: "programming", urlValue: "programmation-c", label: "Programmation C et C++" },
] as const satisfies readonly Choice[];

export const LEVELS = [
  { value: "beginner", urlValue: "debutant", label: "Débutant" },
  { value: "intermediate", urlValue: "intermediaire", label: "Intermédiaire" },
  { value: "advanced", urlValue: "avance", label: "Avancé" },
] as const satisfies readonly Choice[];

export const FORMATS = [
  { value: "onSite", urlValue: "presentiel", label: "Présentiel" },
  { value: "remote", urlValue: "distanciel", label: "À distance" },
  { value: "hybrid", urlValue: "hybride", label: "Hybride" },
] as const satisfies readonly Choice[];

export type Theme = (typeof THEMES)[number]["value"];
export type Level = (typeof LEVELS)[number]["value"];
export type Format = (typeof FORMATS)[number]["value"];

/** The French label of a stored value. */
export function labelOf<Value extends string>(
  choices: readonly Choice<Value>[],
  value: Value,
): string {
  return choices.find((choice) => choice.value === value)?.label ?? value;
}
