/**
 * The account a company pays by transfer (Task 7.3, ADR-042): entered in « Réglages de vente » by a super admin, copied on each
 * invoice to pay. No Payload or Next.js import. Never a real account in the repository.
 */
export type BankDetails = {
  readonly holder: string;
  /** Without spaces. */
  readonly iban: string;
  readonly bic: string;
};

const withoutSpaces = (value: string): string => value.replace(/\s/gu, "").toUpperCase();

/** ISO 13616: letters are numbers from 10, and the whole, first four characters last, leaves 1 when divided by 97. */
export function isIban(value: string): boolean {
  const iban = withoutSpaces(value);
  if (
    !/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban) ||
    (iban.startsWith("FR") && iban.length !== 27)
  ) {
    return false;
  }
  const digits = [...`${iban.slice(4)}${iban.slice(0, 4)}`]
    .map((character) => String(parseInt(character, 36)))
    .join("");
  return [...digits].reduce((rest, digit) => (rest * 10 + Number(digit)) % 97, 0) === 1;
}

export const isBic = (value: string): boolean =>
  /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(withoutSpaces(value));

/** Groups of four, as banks print it. A placeholder is left as it is. */
export const formatIban = (iban: string): string =>
  isIban(iban) ? withoutSpaces(iban).replace(/(.{4})(?=.)/g, "$1 ") : iban;

/** Null while anything is missing: an account is complete, or it is not there. */
export function toBankDetails(stored: {
  bankHolder?: string | null;
  iban?: string | null;
  bic?: string | null;
}): BankDetails | null {
  const holder = stored.bankHolder?.trim() ?? "";
  const iban = stored.iban ?? "";
  const bic = stored.bic ?? "";
  return holder !== "" && isIban(iban) && isBic(bic)
    ? { holder, iban: withoutSpaces(iban), bic: withoutSpaces(bic) }
    : null;
}
