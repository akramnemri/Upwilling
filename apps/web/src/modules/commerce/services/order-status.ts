/** Order states and how a Stripe event changes them. Pure, so every order of arrival can be tested. */
export const ORDER_STATUSES = [
  { value: "awaiting_payment", label: "En attente de paiement" },
  // Stripe accepted a delayed method (e.g. SEPA debit) but the money has not arrived.
  { value: "processing", label: "Paiement en cours" },
  // Purchase order accepted: training goes ahead, payment follows within the agreed terms.
  { value: "confirmed", label: "Confirmée (à échéance)" },
  { value: "paid", label: "Payée" },
  { value: "payment_failed", label: "Paiement refusé" },
  { value: "cancelled", label: "Annulée" },
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number]["value"];

export const PAYMENT_METHODS = [
  { value: "card", label: "Paiement en ligne" },
  { value: "bank_transfer", label: "Virement" },
  { value: "purchase_order", label: "Bon de commande" },
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
] as const;
export type HandledEvent = (typeof HANDLED_EVENTS)[number];

export const isHandledEvent = (type: string): type is HandledEvent =>
  (HANDLED_EVENTS as readonly string[]).includes(type);

/**
 * The order's next state. Stripe does not guarantee the order of events, so the rule is: money received always wins,
 * and nothing takes an order out of `paid` (a refund will be its own operation). A late "completed, not paid yet"
 * never reopens an order whose payment has already failed or expired.
 */
export function nextStatus(
  current: OrderStatus,
  event: { type: HandledEvent; paymentStatus: string },
): OrderStatus {
  if (current === "paid") {
    return "paid";
  }
  switch (event.type) {
    case "checkout.session.async_payment_succeeded":
      return "paid";
    case "checkout.session.completed":
      if (event.paymentStatus !== "unpaid") {
        return "paid";
      }
      return current === "awaiting_payment" ? "processing" : current;
    case "checkout.session.async_payment_failed":
      return "payment_failed";
    case "checkout.session.expired":
      return current === "awaiting_payment" ? "cancelled" : current;
  }
}
