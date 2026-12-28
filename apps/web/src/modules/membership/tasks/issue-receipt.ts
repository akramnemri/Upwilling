import type { TaskConfig } from "payload";

import { issueReceipt } from "../services/receipts";
import { ISSUE_RECEIPT_TASK } from "./queue";

/** Worker: the receipt of an order that was just paid (ADR-030). */
export const issueReceiptTask: TaskConfig<"issueReceipt"> = {
  slug: ISSUE_RECEIPT_TASK,
  label: "Émettre un reçu",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [{ name: "orderId", type: "number", required: true }],
  outputSchema: [{ name: "issued", type: "checkbox", required: true }],
  handler: async ({ input, req }) => ({
    output: { issued: await issueReceipt(req.payload, input.orderId) },
  }),
};
