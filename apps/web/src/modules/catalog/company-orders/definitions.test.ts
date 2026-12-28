import { describe, expect, it } from "vitest";

import {
  canMoveCompanyOrder,
  COMPANY_ORDER_STATUSES,
  type CompanyOrderValues,
  MAX_SEATS_PER_ORDER,
  ORDER_LEAD_MINUTES,
  PAYMENT_PAGE_MINUTES,
} from "./definitions";
import { isSiren, parseCompanyOrder } from "./validation";
import { HOLD_MS } from "../sessions/definitions";

const valid = (changes: Partial<CompanyOrderValues> = {}): CompanyOrderValues => ({
  companyName: "Société Exemple",
  siren: "123 456 782",
  billingAddress: "1 rue de l’Exemple\r\n\r\n00000 Exempleville ",
  contactName: "Prénom Exemple",
  onBehalfOfCompany: true,
  participants: [{ name: " Personne Une ", email: " Une@Example.test " }],
  ...changes,
});
const person = (index: number) => ({
  name: `Personne ${String(index)}`,
  email: `p${String(index)}@example.test`,
});
const errorsOf = (changes: Partial<CompanyOrderValues>) => {
  const parsed = parseCompanyOrder(valid(changes));
  return parsed.ok ? {} : parsed.errors;
};

describe("isSiren", () => {
  it.each([
    ["123456782", true],
    ["123456789", false],
    ["000000000", false],
    ["12345678", false],
    ["1234567820", false],
    ["12345678a", false],
    ["１２３４５６７８２", false],
  ])("%s: %s", (value, expected) => {
    expect(isSiren(value)).toBe(expected);
  });
});

describe("parseCompanyOrder", () => {
  it("cleans what was typed", () => {
    expect(parseCompanyOrder(valid())).toEqual({
      ok: true,
      data: {
        companyName: "Société Exemple",
        siren: "123456782",
        billingAddress: "1 rue de l’Exemple\n00000 Exempleville",
        contactName: "Prénom Exemple",
        participants: [{ name: "Personne Une", email: "une@example.test" }],
      },
    });
  });

  it.each(["companyName", "siren", "billingAddress", "contactName"] as const)(
    "asks for %s, spaces and control characters not counting",
    (field) => {
      for (const value of ["", "  ", "\u0000"]) {
        expect(Object.keys(errorsOf({ [field]: value }))).toEqual([field]);
      }
    },
  );

  it("asks to confirm that a company is ordering", () => {
    expect(Object.keys(errorsOf({ onBehalfOfCompany: false }))).toEqual(["onBehalfOfCompany"]);
  });

  it("takes from one person to the maximum", () => {
    const people = (count: number) => Array.from({ length: count }, (_, index) => person(index));
    expect(Object.keys(errorsOf({ participants: [] }))).toEqual(["participants"]);
    expect(errorsOf({ participants: people(MAX_SEATS_PER_ORDER) })).toEqual({});
    expect(Object.keys(errorsOf({ participants: people(MAX_SEATS_PER_ORDER + 1) }))).toEqual([
      "participants",
    ]);
  });

  it("names the line and the field to correct", () => {
    expect(
      Object.keys(errorsOf({ participants: [person(1), { name: "", email: "pas-une-adresse" }] })),
    ).toEqual(["participants.1.name", "participants.1.email"]);
  });

  it("refuses the same person twice, whatever the case", () => {
    const errors = errorsOf({
      participants: [person(1), person(2), { ...person(3), email: " P1@example.test" }],
    });
    expect(Object.keys(errors)).toEqual(["participants.2.email"]);
  });
});

describe("states", () => {
  it("only allows these moves", () => {
    const moves = COMPANY_ORDER_STATUSES.flatMap((from) =>
      COMPANY_ORDER_STATUSES.filter((to) => canMoveCompanyOrder(from, to)).map(
        (to) => `${from} -> ${to}`,
      ),
    );
    expect(moves).toEqual([
      "pending_payment -> confirmed",
      "pending_payment -> to_refund",
      "pending_payment -> cancelled",
      "confirmed -> to_refund",
      "cancelled -> to_refund",
    ]);
  });

  it("keeps the seats longer than the payment page lives, and the session further away", () => {
    // Stripe refuses a page of less than 30 minutes.
    expect(PAYMENT_PAGE_MINUTES).toBeGreaterThan(30);
    expect(HOLD_MS).toBeGreaterThan(PAYMENT_PAGE_MINUTES * 60_000);
    expect(ORDER_LEAD_MINUTES).toBeGreaterThan(PAYMENT_PAGE_MINUTES);
  });
});
