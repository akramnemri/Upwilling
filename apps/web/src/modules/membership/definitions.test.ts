import { describe, expect, it } from "vitest";

import { canMove, canRenew, placeFor } from "./definitions";

const paidAt = new Date("2027-06-01T10:00:00Z");
const endsAt = new Date("2027-06-20T22:00:00Z");
/** Membership 1 ends at `endsAt`; 2 follows it, 3 follows 2. */
const period = (id: number) => ({
  id,
  endsAt: new Date(endsAt.getTime() + (id - 1) * 30 * 86_400_000),
});

describe("placeFor: what a payment gives", () => {
  it("activates from the payment when nothing is active, even a late renewal", () => {
    for (const renewalOf of [null, 1]) {
      expect(placeFor({ renewalOf }, [], paidAt)).toEqual({ kind: "activate", startsAt: paidAt });
    }
  });

  it("extends the membership it was meant to renew", () => {
    expect(placeFor({ renewalOf: 1 }, [{ id: 1, endsAt }], paidAt)).toEqual({
      kind: "activate",
      startsAt: endsAt,
    });
  });

  it.each([[[1, 2]], [[2, 1]]])("extends a renewal that has not started yet: %j active", (ids) => {
    expect(placeFor({ renewalOf: 2 }, ids.map(period), paidAt)).toEqual({
      kind: "activate",
      startsAt: period(2).endsAt,
    });
  });

  it.each([
    ["a first membership while another is active", null, [1]],
    ["the renewal of something else", 7, [1]],
    ["a second renewal of the same membership", 1, [1, 2]],
    ["a second renewal of a renewal", 2, [1, 2, 3]],
  ])("is to refund: %s", (_name, renewalOf, active) => {
    expect(placeFor({ renewalOf }, active.map(period), paidAt)).toEqual({ kind: "refund" });
  });
});

describe("states", () => {
  it("opens renewals thirty days before the end", () => {
    const before = (days: number) => new Date(endsAt.getTime() - days * 86_400_000);
    expect(canRenew(endsAt, before(31))).toBe(false);
    expect(canRenew(endsAt, before(30))).toBe(true);
  });

  it("lets a late payment revive a cancelled membership, never an ended one", () => {
    expect(canMove("cancelled", "active")).toBe(true);
    expect(canMove("expired", "active")).toBe(false);
    expect(canMove("active", "cancelled")).toBe(false);
  });
});
