/** Whole or half hours, more than zero. */
export function validateDuration(hours: unknown): true | string {
  return typeof hours === "number" && hours > 0 && hours <= 2000 && Number.isInteger(hours * 2)
    ? true
    : "Durée en heures, par demi-heure (par exemple 14 ou 3,5).";
}

/** « 14 heures », « 3,5 heures », « 1 heure » (French uses the plural from two). */
export function formatDuration(hours: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(hours)} ${hours >= 2 ? "heures" : "heure"}`;
}
