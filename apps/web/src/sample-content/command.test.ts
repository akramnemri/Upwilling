import { describe, expect, it } from "vitest";

import { readSampleCommand, RECETTE_FLAG } from "./command";

describe("readSampleCommand", () => {
  it.each(["add", "remove", "check-images"])(
    "refuses %s in production, confirmed or not",
    (action) => {
      expect(readSampleCommand([action], "production")).toHaveProperty("refusal");
      expect(readSampleCommand([action, RECETTE_FLAG], "production")).toHaveProperty("refusal");
    },
  );

  it.each(["add", "remove"] as const)("asks for a confirmation to %s on recette", (action) => {
    expect(readSampleCommand([action], "recette")).toEqual({
      refusal: expect.stringContaining(RECETTE_FLAG) as string,
    });
    expect(readSampleCommand([action, RECETTE_FLAG], "recette")).toEqual({ action });
  });

  it("runs locally without a flag", () => {
    expect(readSampleCommand(["add"], "local")).toEqual({ action: "add" });
  });

  it.each([[[]], [["delete"]], [["add", "--force"]], [["add", "remove"]]])(
    "refuses what it does not know: %j",
    (args) => {
      expect(readSampleCommand(args, "local")).toEqual({
        refusal: expect.stringContaining("Usage") as string,
      });
    },
  );
});
