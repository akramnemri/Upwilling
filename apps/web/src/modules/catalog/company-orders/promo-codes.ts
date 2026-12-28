import type { PromoCode } from "../../../payload-types";
import type { CompanyOrderStatus } from "./definitions";
import { reductionOf, type ReductionValue } from "./amounts";

/** Promo codes of the academy (Task 7.2; AC-10): how they are written and when one is refused. Limits are PROVISIONAL (ADR-036). */

export const PROMO_CODE_MAX_LENGTH = 32;
/** Shown to the buyer, on Stripe's page too: commerce's line has 250 characters for everything. */
export const PROMO_LABEL_MAX_LENGTH = 40;

/** Codes are read aloud and copied by hand: case and spaces do not count. */
export const normalizePromoCode = (typed: string): string =>
  typed.normalize("NFKC").replace(/\s/gu, "").toUpperCase();

export const isPromoCode = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= PROMO_CODE_MAX_LENGTH &&
  /^[A-Z0-9-]{4,}$/.test(value);

/**
 * The orders that use a code: unpaid for now, or paid. Uses are counted from the orders, never kept in a counter: one that is
 * cancelled or expires gives its use back by changing state. So does one « à rembourser »: the buyer got nothing for it. No order
 * comes back into these states, so the count grows only when an order is placed, with the code locked.
 */
export const USES_A_CODE: readonly CompanyOrderStatus[] = ["pending_payment", "confirmed"];

export type CodeRefusal =
  /** Unknown, stopped, not started or over: the same answer for all, which tells a guesser nothing. */
  "invalid" | "otherTraining" | "exhausted" | "alreadyUsed" | "tooLow";

export const valueOf = ({
  kind,
  percent,
  amountCents,
}: Pick<PromoCode, "kind" | "percent" | "amountCents">): ReductionValue =>
  kind === "percent" ? { percent: percent ?? 0 } : { amountCents: amountCents ?? 0 };

/** Why this buyer cannot use this code now; `null` when they can. */
export function codeRefusal(
  code: Pick<
    PromoCode,
    | "active"
    | "startsAt"
    | "endsAt"
    | "training"
    | "kind"
    | "percent"
    | "amountCents"
    | "maxUses"
    | "maxUsesPerAccount"
  >,
  order: { trainingId: number; unitPriceCents: number },
  uses: { total: number; byBuyer: number },
  now: Date,
): CodeRefusal | null {
  const started = !code.startsAt || new Date(code.startsAt) <= now;
  if (code.active !== true || !started || new Date(code.endsAt) <= now) {
    return "invalid";
  }
  const training = typeof code.training === "object" ? code.training?.id : code.training;
  if (training !== undefined && training !== null && training !== order.trainingId) {
    return "otherTraining";
  }
  if (uses.byBuyer >= code.maxUsesPerAccount) {
    return "alreadyUsed";
  }
  if (uses.total >= code.maxUses) {
    return "exhausted";
  }
  return reductionOf(valueOf(code), order.unitPriceCents) === null ? "tooLow" : null;
}
