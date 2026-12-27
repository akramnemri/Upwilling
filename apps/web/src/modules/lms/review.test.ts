import { describe, expect, it } from "vitest";

import { REVIEW_STATES, reviewProblem, type ReviewActor, type ReviewState } from "./review";

const allowed = (actor: ReviewActor, from: ReviewState, to: ReviewState) =>
  reviewProblem({ actor, from, to, publishing: false, note: "note" }) === null;

const movesOf = (actor: ReviewActor) =>
  REVIEW_STATES.flatMap((from) =>
    REVIEW_STATES.filter((to) => from !== to && allowed(actor, from, to)).map(
      (to) => `${from}>${to}`,
    ),
  );

describe("review workflow", () => {
  it("lets an author submit, withdraw and start a new version, never approve", () => {
    expect(movesOf("author")).toEqual([
      "draft>submitted",
      "submitted>draft",
      "changesRequested>submitted",
      "approved>draft",
    ]);
  });

  it("lets a publisher decide on submitted courses only", () => {
    expect(movesOf("publisher")).toEqual([
      "draft>submitted",
      "submitted>draft",
      "submitted>changesRequested",
      "submitted>approved",
      "changesRequested>submitted",
      "approved>draft",
      "approved>changesRequested",
    ]);
  });

  it("locks the content for authors while it is reviewed or approved", () => {
    expect(REVIEW_STATES.filter((state) => allowed("author", state, state))).toEqual([
      "draft",
      "changesRequested",
    ]);
  });

  it("requires a comment to request changes", () => {
    const change = { actor: "publisher", from: "submitted", to: "changesRequested" } as const;
    expect(reviewProblem({ ...change, publishing: false, note: "  " })).toMatch(/commentaire/);
  });

  it("publishes approved courses only, and only by a publisher", () => {
    const publish = (actor: ReviewActor, state: ReviewState) =>
      reviewProblem({ actor, from: state, to: state, publishing: true, note: null });
    expect(publish("publisher", "approved")).toBeNull();
    expect(publish("publisher", "submitted")).not.toBeNull();
    expect(publish("author", "draft")).not.toBeNull();
  });
});
