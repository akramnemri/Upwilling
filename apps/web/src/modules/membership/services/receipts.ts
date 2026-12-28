import { sql } from "@payloadcms/db-postgres";
import type { Payload, PayloadRequest } from "payload";

import { getLogger } from "../../../lib/logger";
import type { Order } from "../../../payload-types";
import { inTransaction, transactionSql } from "../../commerce/server";
import { legalIdentity } from "../../core";
import { MEMBERSHIP_SITE } from "../definitions";
import {
  membershipSubject,
  receiptContent,
  receiptNumber,
  receiptYear,
  type ReceiptKind,
  type ReceiptLine,
} from "../receipts/receipt-content";
import { queueReceipt, queueReceiptEmail } from "../tasks/queue";
import { idOf } from "./member-lock";

/** One lock for all receipts, next to the members' one (member-lock.ts): numbers are given one at a time. */
const NUMBERS_LOCK = 55_002;

/** What an order was for. Null: nothing was given for it (« à rembourser »), or it is not sold by this module. */
type ReceiptSubject = {
  kind: ReceiptKind;
  /** Null once the account is deleted. */
  accountId: number | null;
  lines: ReceiptLine[];
};

/** The one place that knows the kinds: donations (Task 5.6) will be looked for here too. */
async function findSubject(req: PayloadRequest, order: Order): Promise<ReceiptSubject | null> {
  const { docs } = await req.payload.find({
    collection: "memberships",
    where: {
      and: [
        { tenant: { equals: idOf(order.tenant) } },
        { orderReference: { equals: order.reference } },
      ],
    },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  const membership = docs[0];
  // « À rembourser » is a cancelled membership: its payer gets another email, and no receipt.
  if (
    membership === undefined ||
    membership.toRefund === true ||
    (membership.status !== "active" && membership.status !== "expired")
  ) {
    return null;
  }
  const { planName, durationMonths, startsAt, endsAt } = membership;
  if (!startsAt || !endsAt) {
    throw new Error(`membership ${membership.id} is paid without a period`);
  }
  return {
    kind: "membership",
    accountId: idOf(membership.member),
    lines: membershipSubject({
      planName,
      durationMonths,
      startsAt: new Date(startsAt),
      endsAt: new Date(endsAt),
    }),
  };
}

/**
 * Issues the receipt of a paid order and queues its email (ADR-030). Worker only, as the system. Safe to run twice: the
 * second time finds the receipt. Number, receipt, PDF and email job are saved together or not at all, so a failure leaves
 * no gap in the numbers. Returns whether a receipt was issued.
 */
export async function issueReceipt(
  payload: Payload,
  orderId: number,
  now: Date = new Date(),
): Promise<boolean> {
  // Loaded here only: pdfkit and its data files are in the worker's image, not needed by the sites.
  const { renderReceiptPdf } = await import("../receipts/receipt-pdf");
  return inTransaction(payload, async (req) => {
    await transactionSql(req, sql`SELECT pg_advisory_xact_lock(${NUMBERS_LOCK}::int, 0)`);
    const system = { depth: 0, overrideAccess: true, req } as const;
    const existing = await payload.count({
      collection: "receipts",
      where: { order: { equals: orderId } },
      overrideAccess: true,
      req,
    });
    if (existing.totalDocs > 0) {
      return false;
    }
    const order = await payload.findByID({ ...system, collection: "orders", id: orderId });
    const subject = await findSubject(req, order);
    if (subject === null) {
      return false;
    }
    const tenantId = idOf(order.tenant);
    if (tenantId === null || order.status !== "paid" || !order.paidAt || !order.customerName) {
      throw new Error(`order ${orderId} lacks what a receipt needs`);
    }

    const year = receiptYear(now);
    const last = await payload.find({
      ...system,
      collection: "receipts",
      where: { and: [{ tenant: { equals: tenantId } }, { year: { equals: year } }] },
      select: { sequence: true },
      sort: "-sequence",
      limit: 1,
    });
    const sequence = (last.docs[0]?.sequence ?? 0) + 1;
    const number = receiptNumber(year, sequence);
    const settings = await payload.find({
      ...system,
      collection: "site-settings",
      where: { tenant: { equals: tenantId } },
      select: { legal: true },
      limit: 1,
    });
    const content = receiptContent({
      number,
      issuedAt: now,
      issuer: legalIdentity(MEMBERSHIP_SITE, settings.docs[0]?.legal ?? null),
      payerName: order.customerName,
      subject: subject.lines,
      amountCents: order.totalCents,
      paidAt: new Date(order.paidAt),
      orderReference: order.reference,
    });
    const receipt = await payload.create({
      ...system,
      collection: "receipts",
      data: {
        tenant: tenantId,
        number,
        year,
        sequence,
        kind: subject.kind,
        order: order.id,
        account: subject.accountId,
        payerName: order.customerName,
        issuedAt: now.toISOString(),
        content,
        pdf: (await renderReceiptPdf(content, now)).toString("base64"),
      },
    });
    await queueReceiptEmail(req, receipt.id);
    getLogger().info(
      { operation: "receipt.issue", orderId: order.id, receiptId: receipt.id },
      "receipt issued",
    );
    return true;
  });
}

/**
 * The receipts of these orders, by order reference. Runs as the system, people may not read orders: give it only the
 * references of records the person was allowed to read.
 */
export async function findReceiptsByOrder(
  payload: Payload,
  tenantId: number,
  references: readonly string[],
): Promise<Map<string, { id: number; number: string }>> {
  if (references.length === 0) {
    return new Map();
  }
  const { docs } = await payload.find({
    collection: "receipts",
    where: {
      and: [{ tenant: { equals: tenantId } }, { "order.reference": { in: [...references] } }],
    },
    select: { number: true, order: true },
    populate: { orders: { reference: true } },
    depth: 1,
    pagination: false,
    overrideAccess: true,
  });
  return new Map(
    docs.flatMap(({ id, number, order }) =>
      typeof order === "object" ? [[order.reference, { id, number }] as const] : [],
    ),
  );
}

const HOUR_MS = 60 * 60 * 1000;
/** Well past the last retry of a job: what is still missing then will not come by itself. */
const LATE_MS = HOUR_MS;
/** After a week of daily attempts, an email that never leaves needs somebody to look at it. */
const EMAIL_ATTEMPTS_MS = 7 * 24 * HOUR_MS;

/**
 * Worker, daily: queues again the receipts and receipt emails whose job failed for good, for example during a long outage.
 * Payments « à rembourser » have no receipt, and an email that left has its date: neither is queued. Returns how many were.
 */
export async function queueMissingReceipts(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  return inTransaction(payload, async (req) => {
    const withoutReceipt = await idsOf(
      req,
      sql`SELECT o."id" FROM "memberships" m
        JOIN "orders" o ON o."reference" = m."order_reference" AND o."tenant_id" = m."tenant_id"
        LEFT JOIN "receipts" r ON r."order_id" = o."id"
        WHERE r."id" IS NULL AND m."status" IN ('active', 'expired') AND m."to_refund" IS NOT TRUE
          AND m."paid_at" < ${before(LATE_MS)}
        ORDER BY o."id"`,
    );
    const notEmailed = await idsOf(
      req,
      sql`SELECT "id" FROM "receipts"
        WHERE "emailed_at" IS NULL AND "issued_at" < ${before(LATE_MS)}
          AND "issued_at" > ${before(EMAIL_ATTEMPTS_MS)}
        ORDER BY "id"`,
    );
    for (const id of withoutReceipt) {
      await queueReceipt(req, id);
    }
    for (const id of notEmailed) {
      await queueReceiptEmail(req, id);
    }
    return withoutReceipt.length + notEmailed.length;
  });
}

async function idsOf(req: PayloadRequest, query: ReturnType<typeof sql>): Promise<number[]> {
  const rows = (await transactionSql(req, query)) as { id: number }[];
  return rows.map(({ id }) => id);
}
