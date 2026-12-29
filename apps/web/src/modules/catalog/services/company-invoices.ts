import { sql } from "@payloadcms/db-postgres";
import type { Payload, PayloadRequest } from "payload";

import type { CompanyOrder, Invoice, PublicSession } from "../../../payload-types";
import {
  findLegalSettings,
  inTransaction,
  issueCreditNote,
  issueInvoice,
  lockOrder,
  parisDay,
  transactionSql,
  type InvoiceFacts,
  type InvoicingTool,
} from "../../commerce/server";
import { legalIdentity } from "../../core";
import { vatNoteOf } from "../company-orders/amounts";
import { CATALOG_SITE } from "../definitions";
import { formatSessionDates } from "../sessions/session-dates";
import { queueCompanyInvoice, queueCompanyInvoiceEmail } from "../tasks/queue-company-invoice";
import { readCompanyOrder } from "./company-order-state";

/**
 * Invoices and credit notes of the company orders (Task 7.4, ADR-037). Worker only, as the system. This file knows what an order
 * says on an invoice; numbers, files and the register belong to commerce.
 */

/** A title has no limit; a row of the invoice must fit on a page. */
const MAX_TITLE = 300;
/** Printed on credit notes. The only way a paid order with an invoice is undone today. */
const CANCELLED_SESSION = "session annulée par l’académie";

async function invoiceFacts(
  req: PayloadRequest,
  tenantId: number,
  order: CompanyOrder,
  paidAt: Date,
): Promise<InvoiceFacts> {
  const system = { depth: 0, overrideAccess: true, req } as const;
  const { companyName, billingAddress, siren, orderReference } = order;
  if (!companyName || !billingAddress || !siren) {
    throw new Error(`company order ${order.id} lacks what an invoice needs`);
  }
  const settings = await findLegalSettings(req.payload, { tenant: CATALOG_SITE, tenantId }, req);
  if (settings.vatRegime === "standard") {
    // Sold without VAT, invoiced with it: nobody has said how. For a human to look at.
    throw new Error(`company order ${order.id} was sold before the academy charged VAT`);
  }
  const site = await req.payload.find({
    ...system,
    collection: "site-settings",
    where: { tenant: { equals: tenantId } },
    select: { legal: true },
    limit: 1,
  });
  const legal = site.docs[0]?.legal ?? null;
  const vatNumber = legal?.vatNumber?.trim();
  const session: PublicSession = await req.payload.findByID({
    ...system,
    collection: "public-sessions",
    id: typeof order.session === "object" ? order.session.id : order.session,
  });
  const dates = formatSessionDates(new Date(session.startsAt), new Date(session.endsAt));
  const reduction = order.reductionUnitCents ?? 0;
  return {
    seller: [...legalIdentity(CATALOG_SITE, legal), ...(vatNumber ? [vatNumber] : [])],
    buyer: { name: companyName, address: billingAddress, siren },
    lines: [
      {
        label: `Formation « ${order.trainingTitle.slice(0, MAX_TITLE)} », prix par personne. Session ${dates}. Lieu : ${session.location}`,
        quantity: order.seats,
        unitPriceCents: order.unitPriceCents + reduction,
      },
      ...(reduction === 0
        ? []
        : [
            {
              // The company's accounts need not learn that its buyer is a member of the association.
              label: `Réduction par personne : ${order.reductionKind === "member" ? "tarif réduit" : (order.reductionLabel ?? "")}`,
              quantity: order.seats,
              unitPriceCents: -reduction,
            },
          ]),
    ],
    vatMention: vatNoteOf(settings),
    settlement: {
      status: "paid",
      paidOn: parisDay(paidAt),
      means: "par carte bancaire, en ligne",
    },
    orderReference,
  };
}

/**
 * Gives an order the document its state calls for: an invoice once confirmed, a credit note once to refund. Running it again, or
 * several times at once, changes nothing. An order undone before its invoice was made gets neither. Number, document and email
 * job are saved together or not at all, so a failure leaves no gap in the numbers. Returns what was issued.
 *
 * Locks: commerce's order, then the company's, as everywhere, then the numbers. The session is not needed: whoever changes the
 * state of the order writes its row, and waits for us.
 */
export async function settleCompanyInvoice(
  payload: Payload,
  companyOrderId: number,
  tool?: InvoicingTool,
): Promise<Invoice["kind"] | null> {
  return inTransaction(payload, async (req) => {
    const found = await readCompanyOrder(req, companyOrderId);
    const tenantId = typeof found?.tenant === "object" ? found.tenant?.id : found?.tenant;
    if (found === null || typeof tenantId !== "number") {
      throw new Error(`company order ${companyOrderId} disappeared`);
    }
    const order = await lockOrder(req, tenantId, found.orderReference);
    await transactionSql(
      req,
      sql`SELECT 1 FROM "company_orders" WHERE "id" = ${companyOrderId} FOR UPDATE`,
    );
    // Read again now that nobody can change it.
    const companyOrder = await readCompanyOrder(req, companyOrderId);
    const document = {
      site: { tenant: CATALOG_SITE, tenantId },
      order,
      ...(tool === undefined ? {} : { tool }),
    };
    let issued: Invoice | null = null;
    if (companyOrder?.status === "confirmed") {
      if (order.status !== "paid" || !order.paidAt) {
        throw new Error(`company order ${companyOrderId} is confirmed without a payment`);
      }
      const { buyer } = companyOrder;
      issued = await issueInvoice(req, {
        ...document,
        facts: await invoiceFacts(req, tenantId, companyOrder, new Date(order.paidAt)),
        accountId: (typeof buyer === "object" ? buyer?.id : buyer) ?? null,
      });
    } else if (companyOrder?.status === "to_refund") {
      issued = await issueCreditNote(req, { ...document, reason: CANCELLED_SESSION });
    }
    if (issued === null) {
      return null;
    }
    await queueCompanyInvoiceEmail(req, issued.id);
    return issued.kind;
  });
}

const HOUR_MS = 60 * 60 * 1000;
/** Well past the last retry of a job: what is still missing then will not come by itself. */
const LATE_MS = HOUR_MS;
/** After a week of daily attempts, an email that never leaves needs somebody to look at it. */
const EMAIL_ATTEMPTS_MS = 7 * 24 * HOUR_MS;

/**
 * Worker, daily: queues again the invoices, credit notes and emails whose job failed for good, for example during a long outage.
 * Also gives an invoice to the orders paid before invoices existed. Returns how many were queued.
 */
export async function queueMissingCompanyInvoices(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  return inTransaction(payload, async (req) => {
    const ids = async (query: ReturnType<typeof sql>) =>
      ((await transactionSql(req, query)) as { id: number }[]).map(({ id }) => id);
    const unsettled = await ids(sql`
      SELECT c."id" FROM "company_orders" c
      LEFT JOIN "invoices" i ON i."order_reference" = c."order_reference" AND i."kind" = 'invoice'
      LEFT JOIN "invoices" n ON n."order_reference" = c."order_reference" AND n."kind" = 'credit_note'
      WHERE c."updated_at" < ${before(LATE_MS)}
        AND ((c."status" = 'confirmed' AND i."id" IS NULL)
          OR (c."status" = 'to_refund' AND i."id" IS NOT NULL AND n."id" IS NULL))
      ORDER BY c."id"`);
    const notEmailed = await ids(sql`
      SELECT i."id" FROM "invoices" i
      JOIN "company_orders" c ON c."order_reference" = i."order_reference"
      JOIN "orders" o ON o."id" = i."order_id" AND o."customer_email" IS NOT NULL
      WHERE i."emailed_at" IS NULL AND i."created_at" < ${before(LATE_MS)}
        AND i."created_at" > ${before(EMAIL_ATTEMPTS_MS)}
      ORDER BY i."id"`);
    for (const id of unsettled) {
      await queueCompanyInvoice(req, id);
    }
    for (const id of notEmailed) {
      await queueCompanyInvoiceEmail(req, id);
    }
    return unsettled.length + notEmailed.length;
  });
}
