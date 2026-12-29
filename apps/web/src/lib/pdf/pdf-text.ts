/**
 * Our PDF font has no narrow no-break space (U+202F), which Intl puts between thousands in French: it would be printed as an
 * empty box. An ordinary no-break space replaces it. Pages and emails keep the narrow one: their fonts have a fallback.
 */
export const pdfAmount = (amount: string): string => amount.replaceAll("\u202f", "\u00a0");
