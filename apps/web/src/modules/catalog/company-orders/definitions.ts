/**
 * Seats ordered by a company in a public session and paid online (Task 7.1; AC-03): states, limits and what the form accepts.
 * No Payload or Next.js import: the collection, the services, the form and the tests share it. The checks are apart
 * (validation.ts): the form would carry their library to the browser. Limits and delays are PROVISIONAL
 * (docs/modules/commerce.md).
 */
import { RETENTION_DAYS } from "../../core/retention";

export const COMPANY_ORDERS_PATH = "/compte/commandes";
export const NEW_COMPANY_ORDER_PATH = `${COMPANY_ORDERS_PATH}/nouvelle`;
/** Which session the form is about, in its address. */
export const SESSION_PARAM = "session";
/** Chooses a wording when the buyer comes back from Stripe, or could not get there. Proves nothing: anybody can type it. */
export const PAYMENT_PARAM = "paiement";

/** `intent` of the button that only works out the price: anything else orders. */
export const PRICE_INTENT = "price";

export const newCompanyOrderHref = (sessionId: number): string =>
  `${NEW_COMPANY_ORDER_PATH}?${SESSION_PARAM}=${String(sessionId)}`;
export const companyOrderHref = (orderId: number): string =>
  `${COMPANY_ORDERS_PATH}/${String(orderId)}`;

/** The PDF of an invoice or a credit note (Task 7.4). */
export const companyInvoiceHref = (invoiceId: number): string =>
  `${COMPANY_ORDERS_PATH}/facture/${String(invoiceId)}`;

/** Chosen with the order, for good: to change, cancel it and order again. */
export const PAYMENT_METHODS = ["card", "transfer"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Readonly<Record<PaymentMethod, string>> = {
  card: "Carte bancaire",
  transfer: "Virement",
};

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
 * order becomes `to_refund` when the academy cancels the session. Nothing leaves `to_refund`: refunds are made by hand.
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
export const UNPAID_ORDER_RETENTION_DAYS = RETENTION_DAYS.unpaidCompanyOrders;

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
/** Reductions the buyer asks for (Task 7.2), as typed. The group rate needs no asking. */
export type AskedReductions = {
  promoCode: string;
  /** They say they are a member of the association: only then is it checked. */
  member: boolean;
};
/** How the buyer pays (Task 7.3), as typed. The purchase order number counts for a transfer only. */
export type AskedPayment = { method: PaymentMethod; purchaseOrderNumber: string };
export type CompanyOrderInput = Omit<CompanyOrderValues, "onBehalfOfCompany">;

export type CompanyOrderField =
  | Exclude<keyof CompanyOrderValues, "participants">
  | keyof AskedReductions
  | "purchaseOrderNumber"
  | "participants"
  | `participants.${number}.name`
  | `participants.${number}.email`;
/** The first problem of each field, in French. */
export type CompanyOrderErrors = Partial<Record<CompanyOrderField, string>>;
