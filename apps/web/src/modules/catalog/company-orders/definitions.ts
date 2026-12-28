/**
 * Seats ordered by a company in a public session and paid online (Task 7.1; AC-03): states, limits and what the form accepts.
 * No Payload or Next.js import: the collection, the services, the form and the tests share it. Limits and delays are
 * PROVISIONAL (docs/modules/commerce.md).
 */
import { z } from "zod";

export const COMPANY_ORDERS_PATH = "/compte/commandes";
export const NEW_COMPANY_ORDER_PATH = `${COMPANY_ORDERS_PATH}/nouvelle`;
/** Which session the form is about, in its address. */
export const SESSION_PARAM = "session";
/** Chooses a wording when the buyer comes back from Stripe, or could not get there. Proves nothing: anybody can type it. */
export const PAYMENT_PARAM = "paiement";

export const newCompanyOrderHref = (sessionId: number): string =>
  `${NEW_COMPANY_ORDER_PATH}?${SESSION_PARAM}=${String(sessionId)}`;
export const companyOrderHref = (orderId: number): string =>
  `${COMPANY_ORDERS_PATH}/${String(orderId)}`;

export const COMPANY_ORDER_STATUSES = [
  "pending_payment",
  "confirmed",
  "to_refund",
  "cancelled",
] as const;
export type CompanyOrderStatus = (typeof COMPANY_ORDER_STATUSES)[number];

export const COMPANY_ORDER_STATUS_LABELS: Readonly<Record<CompanyOrderStatus, string>> = {
  pending_payment: "En attente de paiement",
  confirmed: "Payée, places confirmées",
  to_refund: "À rembourser",
  cancelled: "Annulée",
};

/**
 * Money that arrives for an order without seats is always owed back, however late: hence `cancelled` to `to_refund`. A paid
 * order becomes `to_refund` when the academy cancels the session. Nothing leaves `to_refund`: refunds are made in Stripe.
 */
const TRANSITIONS: Readonly<Record<CompanyOrderStatus, readonly CompanyOrderStatus[]>> = {
  pending_payment: ["confirmed", "to_refund", "cancelled"],
  confirmed: ["to_refund"],
  to_refund: [],
  cancelled: ["to_refund"],
};

export function canMoveCompanyOrder(from: CompanyOrderStatus, to: CompanyOrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Every such order's reference starts with this, and no other order's does. */
export const COMPANY_ORDER_PREFIX = "session-";
/** Larger groups ask for a quote. */
export const MAX_SEATS_PER_ORDER = 20;
/**
 * Life of the payment page, counted from the order. Much shorter than the seats' own deadline (`HOLD_MS`, 24 h): seats nobody
 * pays for are freed when the page closes, while a payment confirmed late, after an outage of ours, still finds its seats.
 */
export const PAYMENT_PAGE_MINUTES = 60;
/** The page must close, and its payment be confirmed, before the session starts. */
export const ORDER_LEAD_MINUTES = PAYMENT_PAGE_MINUTES + 60;
/** Company, contact and participants of an order nobody paid are erased after this. */
export const UNPAID_ORDER_RETENTION_DAYS = 30;

/** Until when an order can be paid. */
export const payableUntil = (createdAt: Date): Date =>
  new Date(createdAt.getTime() + PAYMENT_PAGE_MINUTES * 60_000);

export type Participant = { name: string; email: string };
/** What the buyer sent, as typed. */
export type CompanyOrderValues = {
  companyName: string;
  siren: string;
  billingAddress: string;
  contactName: string;
  onBehalfOfCompany: boolean;
  participants: Participant[];
};
export type CompanyOrderInput = Omit<CompanyOrderValues, "onBehalfOfCompany">;

export type CompanyOrderField =
  | Exclude<keyof CompanyOrderValues, "participants">
  | "participants"
  | `participants.${number}.name`
  | `participants.${number}.email`;
/** The first problem of each field, in French. */
export type CompanyOrderErrors = Partial<Record<CompanyOrderField, string>>;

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
