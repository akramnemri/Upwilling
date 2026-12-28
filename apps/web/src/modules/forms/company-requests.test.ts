import { describe, expect, it } from "vitest";

import {
  canMoveRequest,
  followUpOf,
  REQUEST_STATUSES,
  requestMoveRefused,
} from "./company-requests";

describe("steps of a company request", () => {
  it("allows exactly these moves, and staying where it is", () => {
    const moves = REQUEST_STATUSES.flatMap((from) =>
      REQUEST_STATUSES.filter((to) => from !== to && canMoveRequest(from, to)).map(
        (to) => `${from} > ${to}`,
      ),
    );
    expect(moves).toEqual([
      "new > quoteSent",
      "new > refused",
      "quoteSent > new",
      "quoteSent > accepted",
      "quoteSent > refused",
      "accepted > quoteSent",
      "refused > new",
      "refused > quoteSent",
    ]);
    expect(REQUEST_STATUSES.every((status) => canMoveRequest(status, status))).toBe(true);
  });

  it("says which steps are possible", () => {
    expect(requestMoveRefused("accepted")).toBe(
      "Depuis « Acceptée », étapes possibles : « Devis envoyé ».",
    );
  });

  it("keeps the shared follow-up in line", () => {
    expect(REQUEST_STATUSES.map(followUpOf)).toEqual(["new", "inProgress", "done", "done"]);
  });
});
