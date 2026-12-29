import type { Payload } from "payload";

import { getLogger } from "../../../lib/logger";
import { eraseUnpaidCustomers } from "../../commerce/server";
import { DONATION_REFERENCE_PREFIX, UNPAID_DONOR_RETENTION_DAYS } from "../donations/rules";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Worker, daily: erases the name and email of the people who started a donation and never paid it (Task 5.6). The donation
 * itself stays: it holds no personal data. An order still waiting for its payment is never touched, however old: Stripe may
 * have been paid without our knowing. It means that a webhook was lost, or that Stripe failed when the page was opened: a
 * warning says so each day, for a human to look at. Returns how many people were erased.
 */
export async function eraseUnpaidDonors(payload: Payload, now: Date = new Date()): Promise<number> {
  const { erased, undecided } = await eraseUnpaidCustomers(payload, {
    referencePrefix: DONATION_REFERENCE_PREFIX,
    before: new Date(now.getTime() - UNPAID_DONOR_RETENTION_DAYS * DAY_MS),
  });
  if (undecided.length > 0) {
    getLogger().warn(
      { operation: "donation.eraseUnpaidDonors", undecided: undecided.length },
      "old donations still wait for a payment: their donors are not erased, check them in Stripe",
    );
  }
  return erased;
}
