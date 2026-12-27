import { sql } from "@payloadcms/db-postgres";
import type { Payload, PayloadRequest } from "payload";

import { AppError } from "../../../lib/errors";
import type { Invoice, Order } from "../../../payload-types";
import type { TenantSlug } from "../../core";
import { buildInvoiceDocument } from "./invoice-document";
import { lockOrder } from "./orders";
import { SELLERS } from "./sellers";
import { inTransaction, transactionSql } from "./transaction";

/**
 * Takes the next number of a legal entity. The counter row stays locked until the transaction ends: a second invoice
 * waits, then gets the following number; if this one fails, its number is released. A PostgreSQL SEQUENCE would leave
 * a gap there. The date is read after the lock, so numbers and dates always go up together.
 */
async function takeInvoiceNumber(
  req: PayloadRequest,
  tenantId: number,
): Promise<{ number: string; issuedOn: string }> {
  const [row] = await transactionSql(
    req,
    sql`
    INSERT INTO "invoice_counters" ("tenant_id", "last_number") VALUES (${tenantId}, 1)
    ON CONFLICT ("tenant_id") DO UPDATE SET "last_number" = "invoice_counters"."last_number" + 1
    RETURNING "last_number", to_char(clock_timestamp() AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD') AS "today"`,
  );
  const { last_number: last, today } = row as { last_number: number; today: string };
  return { number: `F-${String(last).padStart(6, "0")}`, issuedOn: today };
}

/** Paid online: once paid. Transfer: at once, it tells the customer what to pay. Purchase order: once accepted. */
function canBeInvoiced(order: Order): boolean {
  switch (order.method) {
    case "card":
      return order.status === "paid";
    case "bank_transfer":
      return order.status === "awaiting_payment" || order.status === "paid";
    case "purchase_order":
      return order.status === "confirmed" || order.status === "paid";
  }
}

/** Issues the order's invoice, or returns the one already issued. System write: nobody may edit invoices. */
export async function issueInvoice(
  payload: Payload,
  args: { tenant: TenantSlug; tenantId: number; reference: string },
): Promise<Invoice> {
  return inTransaction(payload, async (req) => {
    const order = await lockOrder(req, args.tenantId, args.reference);
    const { docs } = await payload.find({
      collection: "invoices",
      where: { order: { equals: order.id } },
      depth: 0,
      limit: 1,
      overrideAccess: true,
      req,
    });
    if (docs[0] !== undefined) {
      return docs[0];
    }
    if (!canBeInvoiced(order)) {
      throw new AppError("BAD_REQUEST", "Cette commande ne peut pas encore être facturée.", {
        status: 400,
      });
    }
    const document = buildInvoiceDocument(
      order,
      SELLERS[args.tenant],
      await takeInvoiceNumber(req, args.tenantId),
    );
    return payload.create({
      collection: "invoices",
      data: {
        tenant: args.tenantId,
        order: order.id,
        number: document.number,
        issuedOn: document.issuedOn,
        dueOn: document.dueOn,
        totalCents: document.totalCents,
        document,
      },
      depth: 0,
      overrideAccess: true,
      req,
    });
  });
}
