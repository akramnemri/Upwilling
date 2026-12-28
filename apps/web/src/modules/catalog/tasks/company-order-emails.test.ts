import { describe, expect, it } from "vitest";

import { companyOrderEmail } from "./company-order-emails";
import { COMPANY_ORDER_MESSAGES } from "./queue-seat-notification";

const facts = {
  siteName: "UpWilling",
  training: "Linux <embarqué>",
  startsAt: new Date("2027-03-01T08:00:00Z"),
  endsAt: new Date("2027-03-02T16:00:00Z"),
  location: "Salle de test",
  seats: 2,
  totalCents: 90_000,
  vatNote: "[Mention provisoire] Mention de test",
  orderReference: "session-test",
  url: "http://upwilling.localhost:3000/compte/commandes/1",
};

describe("companyOrderEmail", () => {
  it.each(COMPANY_ORDER_MESSAGES)("%s: says which order, and where to see it", (message) => {
    const content = companyOrderEmail(message, facts);
    const everything = JSON.stringify(content);
    expect(everything).toContain(facts.training);
    expect(everything).toContain(facts.url);
    expect(everything).not.toMatch(/undefined|NaN|\[object/);
  });

  it("speaks of a refund only when money was received", () => {
    const refunds = COMPANY_ORDER_MESSAGES.filter((message) =>
      /rembours/i.test(JSON.stringify(companyOrderEmail(message, facts))),
    );
    expect(refunds).toEqual(["seatsLost", "sessionCancelledToRefund"]);
  });
});
