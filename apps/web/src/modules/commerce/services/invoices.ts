import { sql } from "@payloadcms/db-postgres";
import type { Payload, PayloadRequest, TypedUser } from "payload";

import { privateFileNotFound, readRecordId, sendStoredPdf } from "../../../lib/http/private-file";
import { getLogger } from "../../../lib/logger";
import type { Invoice, Order } from "../../../payload-types";
import {
  dayToDate,
  invoiceFilename,
  parisDay,
  totalOf,
  type Correction,
  type Day,
  type InvoiceContent,
  type InvoiceFacts,
  type InvoiceKind,
} from "../invoices/invoice-content";
import type { BankDetails } from "../bank-details";
import type { InvoicingSite, InvoicingTool, IssuedDocument } from "./invoicing-tool";
import { invoicingToolFor } from "./site-invoicing-tool";
import { inTransaction, transactionSql } from "./transaction";

/**
 * The register of invoices and credit notes (Task 7.4, ADR-037): one invoice per order, at most one credit note, each kept with
 * its content and its PDF. Worker only, as the system. PostgreSQL itself refuses a second one, a change or a deletion.
 */

const findDocument = async (
  req: PayloadRequest,
  order: Pick<Order, "id">,
  kind: InvoiceKind,
): Promise<Invoice | null> => {
  const { docs } = await req.payload.find({
    collection: "invoices",
    where: { and: [{ order: { equals: order.id } }, { kind: { equals: kind } }] },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  return docs[0] ?? null;
};

async function register(
  req: PayloadRequest,
  site: InvoicingSite,
  order: Order,
  accountId: number | null,
  facts: InvoiceFacts,
  { pdf, sequence, ...issued }: IssuedDocument,
  corrects: { invoice: Invoice; correction: Correction } | null,
): Promise<Invoice> {
  const kind = corrects === null ? "invoice" : "credit_note";
  const content: InvoiceContent = {
    ...facts,
    ...issued,
    kind,
    corrects: corrects?.correction ?? null,
  };
  const { settlement } = facts;
  const saved = await req.payload.create({
    collection: "invoices",
    data: {
      tenant: site.tenantId,
      kind,
      number: issued.number,
      specimen: issued.specimen,
      sequence,
      order: order.id,
      orderReference: order.reference,
      corrects: corrects?.invoice.id ?? null,
      customerName: facts.buyer.name,
      totalCents: totalOf(facts.lines),
      issuedOn: dayToDate(issued.issuedOn).toISOString(),
      // The dates of a payment say nothing about a credit note.
      ...(kind === "credit_note"
        ? {}
        : settlement.status === "paid"
          ? { paidOn: dayToDate(settlement.paidOn).toISOString() }
          : { dueOn: dayToDate(settlement.dueOn).toISOString() }),
      account: accountId,
      content,
      pdf: pdf.toString("base64"),
    },
    depth: 0,
    overrideAccess: true,
    req,
  });
  getLogger().info(
    { operation: "commerce.issueInvoice", kind, orderId: order.id, invoiceId: saved.id },
    "invoice or credit note issued",
  );
  return saved;
}

/** Whether the order has its invoice already: nothing else has to be worked out then. */
export const hasInvoice = async (req: PayloadRequest, order: Pick<Order, "id">): Promise<boolean> =>
  (await findDocument(req, order, "invoice")) !== null;

/** `order` is what `lockOrder` returned in this same transaction: two jobs of one order go one after the other. */
type Issue = { site: InvoicingSite; order: Order; tool?: InvoicingTool };

/** Issues the order's invoice. Null when it already has one, so running twice changes nothing. */
export async function issueInvoice(
  req: PayloadRequest,
  {
    site,
    order,
    facts,
    accountId,
    tool,
  }: Issue & {
    facts: InvoiceFacts;
    /** Who may download it, besides the site's managers. */
    accountId: number | null;
  },
): Promise<Invoice | null> {
  if ((await findDocument(req, order, "invoice")) !== null) {
    return null;
  }
  // Never guess with money: the job ends « En erreur » for a human to look at.
  if (totalOf(facts.lines) !== order.totalCents || order.currency !== "eur") {
    throw new Error(`invoice of order ${order.reference}: its lines do not add up to its total`);
  }
  const chosen = tool ?? (await invoicingToolFor(req, site));
  const issued = await chosen.issueInvoice(req, { site, reference: order.reference, facts });
  return register(req, site, order, accountId, facts, issued, null);
}

/**
 * Notes that an invoice issued before its payment is paid (Task 7.3), once. Nothing to do for one that says so already, or that a
 * credit note has cancelled: that money is owed back.
 */
export async function noteInvoicePaid(
  req: PayloadRequest,
  { site, order, tool }: Issue,
  paidOn: Day,
): Promise<void> {
  const invoice = await findDocument(req, order, "invoice");
  if (
    invoice === null ||
    invoice.paidOn ||
    (await findDocument(req, order, "credit_note")) !== null
  ) {
    return;
  }
  await (tool ?? (await invoicingToolFor(req, site))).markPaid(req, {
    site,
    number: invoice.number,
    paidOn,
  });
  await req.payload.update({
    collection: "invoices",
    id: invoice.id,
    data: { paidOn: dayToDate(paidOn).toISOString() },
    depth: 0,
    overrideAccess: true,
    req,
  });
}

/**
 * Cancels the order's invoice by a credit note of the same amount. Null when there is no invoice to cancel, or when it is
 * cancelled already. The credit note says what the invoice said, whatever has changed since.
 */
export async function issueCreditNote(
  req: PayloadRequest,
  { site, order, reason, tool }: Issue & { reason: string },
): Promise<Invoice | null> {
  const invoice = await findDocument(req, order, "invoice");
  if (invoice === null || (await findDocument(req, order, "credit_note")) !== null) {
    return null;
  }
  // Saved by `register`, and never changed since.
  const {
    kind: _kind,
    number,
    issuedOn,
    specimen: _specimen,
    corrects: _corrects,
    ...facts
  } = invoice.content as unknown as InvoiceContent;
  const correction = { number, issuedOn, reason, ...(invoice.paidOn ? {} : { unpaid: true }) };
  const chosen = tool ?? (await invoicingToolFor(req, site));
  const issued = await chosen.issueCreditNote(req, {
    site,
    reference: `${order.reference}-avoir`,
    facts,
    corrects: correction,
  });
  const accountId = typeof invoice.account === "object" ? invoice.account?.id : invoice.account;
  return register(req, site, order, accountId ?? null, facts, issued, { invoice, correction });
}

export type EmailedInvoice = Pick<Invoice, "kind" | "number" | "specimen" | "orderReference"> & {
  /** Money already received for it (on a credit note: to give back), or not. */
  paid: boolean;
  to: string;
  attachment: { filename: string; content: Buffer; contentType: string };
};

/**
 * Hands a document to `send`, once: `emailedAt` is saved as soon as `send` returns. Its row is held meanwhile, so that the
 * same job queued twice cannot send twice; only a crash between the two could. Returns whether it was sent.
 */
export async function emailInvoice(
  payload: Payload,
  invoiceId: number,
  send: (req: PayloadRequest, invoice: EmailedInvoice) => Promise<void>,
): Promise<boolean> {
  return inTransaction(payload, async (req) => {
    const free = await transactionSql(
      req,
      sql`SELECT 1 FROM "invoices" WHERE "id" = ${invoiceId} AND "emailed_at" IS NULL FOR UPDATE SKIP LOCKED`,
    );
    if (free.length === 0) {
      return false;
    }
    const invoice = await payload.findByID({
      collection: "invoices",
      id: invoiceId,
      populate: { orders: { customerEmail: true } },
      depth: 1,
      overrideAccess: true,
      showHiddenFields: true,
      req,
    });
    const to = typeof invoice.order === "object" ? invoice.order.customerEmail : null;
    if (!to) {
      return false;
    }
    const { kind, number, specimen, orderReference } = invoice;
    const { corrects } = invoice.content as unknown as InvoiceContent;
    await send(req, {
      kind,
      paid: corrects === null ? Boolean(invoice.paidOn) : corrects.unpaid !== true,
      number,
      specimen,
      orderReference,
      to,
      attachment: {
        filename: invoiceFilename(kind, number),
        content: Buffer.from(invoice.pdf, "base64"),
        contentType: "application/pdf",
      },
    });
    await payload.update({
      collection: "invoices",
      id: invoiceId,
      data: { emailedAt: new Date().toISOString() },
      depth: 0,
      overrideAccess: true,
      req,
    });
    return true;
  });
}

export type InvoiceLink = Pick<Invoice, "id" | "kind" | "number">;

/** The documents of an order that this person may read, the invoice first. */
export async function findInvoicesOfOrder(
  payload: Payload,
  user: TypedUser,
  orderReference: string,
): Promise<InvoiceLink[]> {
  const { docs } = await payload.find({
    collection: "invoices",
    where: { orderReference: { equals: orderReference } },
    select: { kind: true, number: true },
    sort: "id",
    depth: 0,
    limit: 2,
    user,
    overrideAccess: false,
  });
  return docs.map(({ id, kind, number }) => ({ id, kind, number }));
}

export type TransferInstructions = { readonly invoiceNumber: string; readonly bank: BankDetails };

/**
 * Where to send the money of an order, as its invoice says, so that the page and the PDF never differ. Null before the invoice is
 * there, and for whoever may not read it.
 */
export async function findTransferInstructions(
  payload: Payload,
  user: TypedUser,
  orderReference: string,
): Promise<TransferInstructions | null> {
  const { docs } = await payload.find({
    collection: "invoices",
    where: {
      and: [{ orderReference: { equals: orderReference } }, { kind: { equals: "invoice" } }],
    },
    select: { number: true, content: true },
    depth: 0,
    limit: 1,
    user,
    overrideAccess: false,
  });
  const invoice = docs[0];
  const { bank } = (invoice?.content ?? {}) as unknown as Partial<InvoiceContent>;
  return invoice === undefined || bank === undefined
    ? null
    : { invoiceNumber: invoice.number, bank };
}

/** The PDF, for its buyer, the managers of its site and super admins. The access rule decides, at every download. */
export async function serveInvoice(
  payload: Payload,
  rawId: string,
  user: TypedUser | null,
): Promise<Response> {
  const id = readRecordId(rawId);
  if (user === null || id === null) {
    return privateFileNotFound();
  }
  const { docs } = await payload.find({
    collection: "invoices",
    where: { id: { equals: id } },
    select: { kind: true, number: true },
    depth: 0,
    limit: 1,
    user,
    overrideAccess: false,
  });
  const invoice = docs[0];
  if (invoice === undefined) {
    return privateFileNotFound();
  }
  const { pdf } = await payload.findByID({
    collection: "invoices",
    id,
    select: { pdf: true },
    depth: 0,
    // Read just above with the user's own rights. This field is hidden from every answer of the API.
    overrideAccess: true,
    showHiddenFields: true,
  });
  return sendStoredPdf(pdf, invoiceFilename(invoice.kind, invoice.number));
}

/** Data access request: the documents of one account. The rest of the order is in `exportOrders`. System read. */
export async function exportInvoices(
  payload: Payload,
  tenantId: number,
  userId: number,
): Promise<{ kind: InvoiceKind; number: string; issuedOn: string; totalCents: number }[]> {
  const { docs } = await payload.find({
    collection: "invoices",
    where: { and: [{ tenant: { equals: tenantId } }, { account: { equals: userId } }] },
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs.map(({ kind, number, issuedOn, totalCents }) => ({
    kind,
    number,
    issuedOn: parisDay(new Date(issuedOn)),
    totalCents,
  }));
}
