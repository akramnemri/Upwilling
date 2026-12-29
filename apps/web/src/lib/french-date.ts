/** « 1 mars » as French writes it: « 1er mars ». `Intl` leaves the plain number. Takes a long date, with or without its weekday. */
export const withFirstOfMonth = (longDate: string): string =>
  longDate.replace(/(?<!\d)1(?=\s\p{L}{3,})/u, "1er");
