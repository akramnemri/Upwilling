import { z } from "zod";

import {
  type AskedPayment,
  type CompanyOrderErrors,
  type CompanyOrderField,
  type CompanyOrderInput,
  type CompanyOrderValues,
  MAX_SEATS_PER_ORDER,
} from "./definitions";
import { MAX_PURCHASE_ORDER_NUMBER } from "./transfer";

/** What a buyer sent, checked on the server (Task 7.1). Never imported by the form: see definitions.ts. */

/** The check digit of a SIREN (Luhn): catches a mistyped number, not a company that does not exist. */
export function isSiren(value: string): boolean {
  if (!/^\d{9}$/.test(value) || value === "000000000") {
    return false;
  }
  const sum = [...value].reduce((total, digit, index) => {
    const doubled = Number(digit) * (index % 2 === 1 ? 2 : 1);
    return total + (doubled > 9 ? doubled - 9 : doubled);
  }, 0);
  return sum % 10 === 0;
}

// Control characters have no place in these fields, and PostgreSQL refuses the null character.
const oneLine = (value: string): string => value.replace(/\p{Cc}+/gu, " ").trim();
const manyLines = (value: string): string =>
  value
    .split(/\r\n?|\n/)
    .map(oneLine)
    .filter((part) => part !== "")
    .join("\n");

const text = (clean: (value: string) => string, empty: string, max: number) =>
  z
    .string()
    .transform(clean)
    .pipe(
      z
        .string()
        .min(1, empty)
        .max(max, `${String(max)} caractères au maximum.`),
    );

const companyOrderSchema = z.object({
  companyName: text(oneLine, "Indiquez la raison sociale de l’entreprise.", 150),
  siren: z
    .string()
    .transform((value) => value.replace(/\s/g, ""))
    .refine(isSiren, "Saisissez les 9 chiffres du numéro SIREN, par exemple 123 456 782."),
  billingAddress: text(manyLines, "Indiquez l’adresse de facturation.", 300),
  contactName: text(oneLine, "Indiquez votre nom.", 100),
  onBehalfOfCompany: z.literal(true, "Confirmez que vous commandez pour une entreprise."),
  participants: z
    .array(
      z.object({
        name: text(oneLine, "Indiquez le nom de cette personne.", 100),
        email: z
          .string()
          .transform((value) => value.trim().toLowerCase())
          .pipe(
            z
              .email("Saisissez une adresse e-mail valide, par exemple nom@exemple.fr.")
              .max(254, "254 caractères au maximum."),
          ),
      }),
    )
    .min(1, "Indiquez au moins une personne à inscrire.")
    .max(
      MAX_SEATS_PER_ORDER,
      `${String(MAX_SEATS_PER_ORDER)} personnes au maximum par commande. Pour un groupe plus grand, demandez un devis.`,
    ),
});

/** The only check that counts: the browser's own are a convenience. */
export function parseCompanyOrder(
  values: CompanyOrderValues,
): { ok: true; data: CompanyOrderInput } | { ok: false; errors: CompanyOrderErrors } {
  const parsed = companyOrderSchema.safeParse(values);
  const errors: CompanyOrderErrors = {};
  for (const { path, message } of parsed.error?.issues ?? []) {
    errors[path.join(".") as CompanyOrderField] ??= message;
  }
  // Same rule as for a person's own seat: one seat each.
  const emails = values.participants.map(({ email }) => email.trim().toLowerCase());
  emails.forEach((email, index) => {
    if (email !== "" && emails.indexOf(email) !== index) {
      errors[`participants.${index}.email`] ??= "Cette adresse est déjà utilisée plus haut.";
    }
  });
  if (!parsed.success || Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  const { companyName, siren, billingAddress, contactName, participants } = parsed.data;
  return { ok: true, data: { companyName, siren, billingAddress, contactName, participants } };
}

/** The buyer's own purchase order number, cleaned: null without one, or an error. Nothing is read with a card. */
export function parsePurchaseOrderNumber({
  method,
  purchaseOrderNumber,
}: AskedPayment): { ok: true; number: string | null } | { ok: false; error: string } {
  const number = method === "transfer" ? oneLine(purchaseOrderNumber) : "";
  return number.length > MAX_PURCHASE_ORDER_NUMBER
    ? { ok: false, error: `${String(MAX_PURCHASE_ORDER_NUMBER)} caractères au maximum.` }
    : { ok: true, number: number === "" ? null : number };
}
