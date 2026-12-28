import type { PayloadRequest } from "payload";

/** Jobs that follow a payment (Task 5.5 PR B). Their input is a number: no name, address or content is stored with a job. */
export const ISSUE_RECEIPT_TASK = "issueReceipt";
export const RECEIPT_EMAIL_TASK = "receiptEmail";
export const REFUND_NOTICE_TASK = "refundNotice";

// All in the caller's transaction: queued only if what they follow is saved.

export async function queueReceipt(req: PayloadRequest, orderId: number): Promise<void> {
  await req.payload.jobs.queue({ task: ISSUE_RECEIPT_TASK, input: { orderId }, req });
}

export async function queueReceiptEmail(req: PayloadRequest, receiptId: number): Promise<void> {
  await req.payload.jobs.queue({ task: RECEIPT_EMAIL_TASK, input: { receiptId }, req });
}

export async function queueRefundNotice(req: PayloadRequest, membershipId: number): Promise<void> {
  await req.payload.jobs.queue({ task: REFUND_NOTICE_TASK, input: { membershipId }, req });
}
