import { createHmac } from "node:crypto";

import {
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from "payload";

import { type AnalyticsEventName, recordEvent } from "../../analytics/server";
import type { TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import { queueEmail, type EmailTemplate } from "../../notifications";
import type { FormKind } from "../definitions";
import type { Submission } from "../validation";

const DAY_MS = 24 * 60 * 60 * 1000;

export type StoredSubmission =
  /** `notified` is false when the site has no contact address: the message waits in the admin. */
  | { outcome: "stored"; id: number; notified: boolean }
  /** The same message arrived less than a day ago (double click, reload, retry): nothing new is kept or sent. */
  | { outcome: "duplicate" };

/**
 * Identifies one message on one site for one UTC day. An HMAC keyed with Payload's secret, so the column cannot be
 * used to guess who wrote what.
 */
function dedupeKey(
  secret: string,
  tenant: TenantSlug,
  submission: Submission,
  day: number,
): string {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["form-submission", tenant, day, submission]))
    .digest("hex");
}

/** True when the same message was stored in the last 24 hours. */
async function alreadyReceived(payload: Payload, keys: string[], now: Date): Promise<boolean> {
  // System lookup: visitors may not read messages, and only a yes/no leaves this function.
  const { totalDocs } = await payload.count({
    collection: "form-submissions",
    where: {
      and: [
        { dedupeKey: { in: keys } },
        { createdAt: { greater_than: new Date(now.getTime() - DAY_MS).toISOString() } },
      ],
    },
    overrideAccess: true,
  });
  return totalDocs > 0;
}

/** What each form counts as in the statistics (docs/analytics/events.md); null: not counted. */
const RECEIVED_EVENTS = {
  contact: "contact_message_received",
  volunteer: "volunteer_application_received",
  // Its event name is only reserved for now: it would carry the training.
  inCompanyRequest: null,
} as const satisfies Record<FormKind, AnalyticsEventName | null>;

/**
 * Keeps a validated message for `tenant` and queues the internal notification, in one transaction: there is never a
 * notification without its message, nor a message whose notification was forgotten. The analytics event joins the same
 * transaction, so a message is counted once or not at all, but a failed event never costs the message.
 *
 * Runs as the system, not as the visitor: nobody may create messages through access control, and this is the one way
 * in. The caller has checked the site, the switch, the rate limit and the anti-bot answer.
 */
export async function storeSubmission(
  payload: Payload,
  tenant: TenantSlug,
  submission: Submission,
  now: Date = new Date(),
): Promise<StoredSubmission> {
  const today = Math.floor(now.getTime() / DAY_MS);
  const key = dedupeKey(payload.secret, tenant, submission, today);
  // Yesterday's key too: a retry just after midnight is still the same message.
  const recentKeys = [key, dedupeKey(payload.secret, tenant, submission, today - 1)];
  if (await alreadyReceived(payload, recentKeys, now)) {
    return { outcome: "duplicate" };
  }

  const tenantId = await findTenantId(tenant);
  const req = await createLocalReq({}, payload);
  const shouldCommit = await initTransaction(req);
  try {
    const { id } = await payload.create({
      collection: "form-submissions",
      data: { ...submission, tenant: tenantId, status: "new", dedupeKey: key },
      depth: 0,
      overrideAccess: true,
      req,
    });
    const notified = await notifyStaff(payload, req, tenant, tenantId, submission, id);
    const eventName = RECEIVED_EVENTS[submission.kind];
    if (eventName !== null) {
      await recordEvent(req, tenant, { name: eventName }, now);
    }
    if (shouldCommit) {
      await commitTransaction(req);
    }
    return { outcome: "stored", id, notified };
  } catch (error) {
    await killTransaction(req);
    // Two identical messages at the same moment: the unique index refused the second one.
    if (await alreadyReceived(payload, [key], now)) {
      return { outcome: "duplicate" };
    }
    throw error;
  }
}

const NOTIFICATIONS: Readonly<Record<FormKind, EmailTemplate>> = {
  contact: "contactReceived",
  volunteer: "volunteerReceived",
  inCompanyRequest: "inCompanyRequestReceived",
};

/**
 * Tells the site's contact address that a message is waiting. The email carries the message's number only, never who
 * wrote or what: mailboxes are copied, forwarded and kept longer than the retention set here.
 */
async function notifyStaff(
  payload: Payload,
  req: PayloadRequest,
  tenant: TenantSlug,
  tenantId: number,
  submission: Submission,
  id: number,
): Promise<boolean> {
  const { docs } = await payload.find({
    collection: "site-settings",
    where: { tenant: { equals: tenantId } },
    select: { contactEmail: true },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  const to = docs[0]?.contactEmail;
  if (to === null || to === undefined || to === "") {
    return false;
  }
  await queueEmail(
    payload,
    {
      to,
      template: NOTIFICATIONS[submission.kind],
      site: tenant,
      reference: String(id),
    },
    { req },
  );
  return true;
}
