import { sql } from "@payloadcms/db-postgres";
import type { PayloadRequest } from "payload";

import { getEnv, type DeployEnv } from "../../../lib/env";
import {
  invoiceNumber,
  parisDay,
  type InvoiceContent,
  type InvoiceFacts,
} from "../invoices/invoice-content";
import type { InvoicingSite, InvoicingTool, IssuedDocument } from "./invoicing-tool";
import { findLegalSettings } from "./legal-settings";
import { transactionSql } from "./transaction";

/** One lock per legal entity (55_002 is the receipts'): numbers are given one at a time. */
const NUMBERS_LOCK = 74_001;

/**
 * The next number of a legal entity. The lock is held until the transaction ends: another document waits, then gets the
 * following number; if this one fails, its number is free again. A PostgreSQL sequence would leave a gap there.
 */
async function nextSequence(
  req: PayloadRequest,
  { tenantId }: InvoicingSite,
  specimen: boolean,
): Promise<number> {
  await transactionSql(
    req,
    sql`SELECT pg_advisory_xact_lock(${NUMBERS_LOCK}::int, ${tenantId}::int)`,
  );
  const { docs } = await req.payload.find({
    collection: "invoices",
    where: {
      and: [
        { tenant: { equals: tenantId } },
        { specimen: { equals: specimen } },
        // PostgreSQL sorts empty values first: a document numbered by another tool would restart our series.
        { sequence: { exists: true } },
      ],
    },
    select: { sequence: true },
    sort: "-sequence",
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  return (docs[0]?.sequence ?? 0) + 1;
}

/**
 * Invoices made by the site itself: our numbers and our PDF. It keeps nothing, the register does, in the same transaction:
 * that is why it needs no `reference` to be repeatable.
 */
function siteInvoicingTool(specimen: boolean): InvoicingTool {
  const issue = async (
    req: PayloadRequest,
    site: InvoicingSite,
    facts: InvoiceFacts,
    document: Pick<InvoiceContent, "kind" | "corrects">,
  ): Promise<IssuedDocument> => {
    // Loaded here only: pdfkit and its data files are in the worker's image, not needed by the sites.
    const { renderInvoicePdf } = await import("../invoices/invoice-pdf");
    const sequence = await nextSequence(req, site, specimen);
    const number = invoiceNumber(sequence, specimen);
    // Read once the lock is held, so that numbers and dates go up together.
    const issuedOn = parisDay(new Date());
    const pdf = await renderInvoicePdf({ ...facts, ...document, number, issuedOn, specimen });
    return { number, issuedOn, specimen, sequence, pdf };
  };
  return {
    issueInvoice: (req, { site, facts }) =>
      issue(req, site, facts, { kind: "invoice", corrects: null }),
    issueCreditNote: (req, { site, facts, corrects }) =>
      issue(req, site, facts, { kind: "credit_note", corrects }),
    // Nothing to tell anybody: the register notes the payment.
    markPaid: () => Promise.resolve(),
  };
}

/**
 * The invoicing tool of a site: the one place to change when a real one is chosen. Documents are specimens until production
 * AND the accountant's validation (« Réglages de vente »). Production makes no specimen: the job fails, for a human to look at.
 */
export async function invoicingToolFor(
  req: PayloadRequest,
  site: InvoicingSite,
  deployEnv: DeployEnv = getEnv().DEPLOY_ENV,
): Promise<InvoicingTool> {
  if (deployEnv !== "production") {
    return siteInvoicingTool(true);
  }
  if (!(await findLegalSettings(req.payload, site, req)).confirmed) {
    throw new Error(`no invoice for ${site.tenant}: its sales settings are not validated`);
  }
  return siteInvoicingTool(false);
}
