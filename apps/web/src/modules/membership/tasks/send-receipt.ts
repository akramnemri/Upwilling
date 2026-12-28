import { sql } from "@payloadcms/db-postgres";
import type { Payload, TaskConfig } from "payload";

import { getEnv } from "../../../lib/env";
import { inTransaction, transactionSql } from "../../commerce/server";
import { siteUrl } from "../../core/payload";
import { sendSiteEmail } from "../../notifications";
import { MEMBERSHIP_SITE, OWN_MEMBERSHIP_PATH } from "../definitions";
import type { ReceiptKind } from "../receipts/receipt-content";
import { receiptFilename } from "../services/receipt-file";
import { receiptEmail } from "./payment-emails";
import { RECEIPT_EMAIL_TASK } from "./queue";

/** One sender at a time for one receipt. */
const EMAIL_LOCK = 55_003;

/** Where each kind of receipt can be downloaded again. Donors have no account. */
const ACCOUNT_PAGES: Readonly<Record<ReceiptKind, string | null>> = {
  membership: OWN_MEMBERSHIP_PATH,
  donation: null,
};

/**
 * Sends a receipt already issued, once: `emailedAt` is saved as soon as the mail server accepts it. The lock is held while
 * sending, so that the same job queued twice cannot send twice. Only a crash between the two could.
 */
async function sendReceipt(payload: Payload, receiptId: number): Promise<boolean> {
  return inTransaction(payload, async (req) => {
    const [lock] = (await transactionSql(
      req,
      sql`SELECT pg_try_advisory_xact_lock(${EMAIL_LOCK}::int, ${receiptId}::int) AS "free"`,
    )) as { free: boolean }[];
    if (lock?.free !== true) {
      return false;
    }
    const { number, kind, pdf, emailedAt, order } = await payload.findByID({
      collection: "receipts",
      id: receiptId,
      populate: { orders: { customerEmail: true } },
      depth: 1,
      overrideAccess: true,
      showHiddenFields: true,
      req,
    });
    const to = typeof order === "object" ? order.customerEmail : null;
    if (emailedAt || !to) {
      return false;
    }
    const page = ACCOUNT_PAGES[kind];
    await sendSiteEmail(payload, {
      req,
      site: MEMBERSHIP_SITE,
      to,
      content: (siteName) =>
        receiptEmail({
          siteName,
          number,
          kind,
          url: page === null ? null : `${siteUrl(MEMBERSHIP_SITE, getEnv())}${page}`,
        }),
      attachments: [
        {
          filename: receiptFilename(number),
          content: Buffer.from(pdf, "base64"),
          contentType: "application/pdf",
        },
      ],
    });
    await payload.update({
      collection: "receipts",
      id: receiptId,
      data: { emailedAt: new Date().toISOString() },
      depth: 0,
      overrideAccess: true,
      req,
    });
    return true;
  });
}

/** Worker: emails a receipt (Task 5.5 PR B). Retried like `sendEmail`. Runs as the system. */
export const receiptEmailTask: TaskConfig<"receiptEmail"> = {
  slug: RECEIPT_EMAIL_TASK,
  label: "Envoyer un reçu par e-mail",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [{ name: "receiptId", type: "number", required: true }],
  outputSchema: [{ name: "sent", type: "checkbox", required: true }],
  handler: async ({ input, req }) => ({
    output: { sent: await sendReceipt(req.payload, input.receiptId) },
  }),
};
