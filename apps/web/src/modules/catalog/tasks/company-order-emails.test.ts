import { describe, expect, it } from "vitest";

import { companyOrderEmail, transferToCheckEmail, type BuyerMessage } from "./company-order-emails";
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
  transfer: { dueOn: "2027-02-03", heldUntil: "2027-02-10" },
  url: "http://upwilling.localhost:3000/compte/commandes/1",
};

const TO_THE_BUYER = COMPANY_ORDER_MESSAGES.filter(
  (message): message is BuyerMessage => message !== "transferToCheck",
);

describe("companyOrderEmail", () => {
  it.each(TO_THE_BUYER)("%s: says which order, and where to see it", (message) => {
    const content = companyOrderEmail(message, facts);
    const everything = JSON.stringify(content);
    expect(everything).toContain(facts.training);
    expect(everything).toContain(facts.url);
    expect(everything).not.toMatch(/undefined|NaN|\[object/);
  });

  it("speaks of a refund only when money was received", () => {
    const refunds = TO_THE_BUYER.filter((message) =>
      /rembours/i.test(JSON.stringify(companyOrderEmail(message, facts))),
    );
    expect(refunds).toEqual(["seatsLost", "sessionCancelledToRefund"]);
  });

  it("never says that the participants received nothing: a training with an online course invites them", () => {
    for (const message of TO_THE_BUYER) {
      expect(JSON.stringify(companyOrderEmail(message, facts))).not.toContain("rien envoyé");
    }
  });

  it("reminds of a transfer with its days, and never with an account number (Task 7.3)", () => {
    for (const message of ["transferDueSoon", "transferLate"] as const) {
      const text = JSON.stringify(companyOrderEmail(message, facts));
      expect(text).toContain("3 février 2027");
      expect(text).toContain("10 février 2027");
      expect(text).not.toContain("IBAN");
    }
  });

  it("tells the academy which order to check, and nothing about the company", () => {
    const text = JSON.stringify(
      transferToCheckEmail({
        siteName: "UpWilling",
        companyOrderId: 12,
        totalCents: 90_000,
        heldUntil: "2027-02-10",
      }),
    );
    expect(text).toContain("n° 12");
    expect(text).toContain("10 février 2027");
    expect(text).not.toMatch(/undefined|NaN/);
  });
});
