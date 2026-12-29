import { sql } from "@payloadcms/db-postgres";
import type { PayloadRequest } from "payload";

import type { PromoCode, Training } from "../../../payload-types";
import { findLegalSettings, transactionSql, type CommerceSite } from "../../commerce/server";
import { isActiveMember } from "../../membership/server";
import { listPrice, type CompanyPricing } from "../company-orders/amounts";
import type { AskedReductions } from "../company-orders/definitions";
import {
  codeRefusal,
  isPromoCode,
  normalizePromoCode,
  valueOf,
  type CodeRefusal,
} from "../company-orders/promo-codes";
import { toTrainingPrice } from "../price";
import { countCodeUses } from "./promo-code-uses";

/**
 * What the price of a company's seats depends on (Task 7.2; AC-10, ADR-036), read from the database. The calculation itself is in
 * company-orders/amounts.ts. System reads: codes and rates are closed to buyers, who learn only what applies to them.
 */

/** What the buyer asked for and cannot have. */
export type RefusedReductions = { code?: CodeRefusal; member?: "notMember" };

export type FoundPricing = {
  /** Null when these seats are not sold online. A refused reduction is simply not in it. */
  pricing: CompanyPricing | null;
  promoCodeId: number | null;
  refused: RefusedReductions;
};

/**
 * Holds a code until the transaction ends: two orders after its last use go one after the other, whatever their sessions. Taken
 * after the session's lock, and nothing is locked after it, so no two orders can wait for each other.
 */
export async function lockPromoCode(
  req: PayloadRequest,
  tenantId: number,
  typed: string,
): Promise<void> {
  await transactionSql(
    req,
    sql`SELECT 1 FROM "promo_codes" WHERE "tenant_id" = ${tenantId} AND "code" = ${normalizePromoCode(typed)} FOR UPDATE`,
  );
}

async function findCode(
  req: PayloadRequest,
  tenantId: number,
  typed: string,
): Promise<PromoCode | null> {
  const code = normalizePromoCode(typed);
  if (!isPromoCode(code)) {
    return null;
  }
  const { docs } = await req.payload.find({
    collection: "promo-codes",
    where: { and: [{ tenant: { equals: tenantId } }, { code: { equals: code } }] },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  return docs[0] ?? null;
}

/** `buyer`: null for the price anybody sees, before asking for a reduction. */
export async function findPricing(
  req: PayloadRequest,
  site: CommerceSite,
  training: Pick<Training, "id" | "onQuote" | "priceExclTaxCents">,
  buyer: { id: number; asked: AskedReductions } | null,
  now: Date,
): Promise<FoundPricing> {
  const refused: RefusedReductions = {};
  const list = listPrice(
    toTrainingPrice(training),
    await findLegalSettings(req.payload, site, req),
  );
  if (list === null) {
    return { pricing: null, promoCodeId: null, refused };
  }
  const { docs } = await req.payload.find({
    collection: "reduced-rates",
    where: { tenant: { equals: site.tenantId } },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  const memberPercent = docs[0]?.memberPercent ?? null;

  let isMember = false;
  if (buyer?.asked.member === true && memberPercent !== null) {
    isMember = await isActiveMember(req, buyer.id, now);
    if (!isMember) {
      refused.member = "notMember";
    }
  }

  let code: PromoCode | null = null;
  if (buyer !== null && buyer.asked.promoCode.trim() !== "") {
    code = await findCode(req, site.tenantId, buyer.asked.promoCode);
    const why =
      code === null
        ? "invalid"
        : codeRefusal(
            code,
            { trainingId: training.id, unitPriceCents: list.listUnitPriceCents },
            {
              total: await countCodeUses(req, code.id),
              byBuyer: await countCodeUses(req, code.id, buyer.id),
            },
            now,
          );
    if (why !== null) {
      refused.code = why;
      code = null;
    }
  }
  return {
    pricing: {
      ...list,
      groupRates: (docs[0]?.groupRates ?? []).map(({ minSeats, percent }) => ({
        minSeats,
        percent,
      })),
      memberPercent,
      isMember,
      code: code === null ? null : { code: code.code, label: code.label, value: valueOf(code) },
    },
    promoCodeId: code?.id ?? null,
    refused,
  };
}
