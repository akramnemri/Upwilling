import { describe, expect, it } from "vitest";

import { stripeFor, webhookSecretFor } from "./stripe-client";

describe("Stripe credentials (ADR-011)", () => {
  const env = {
    STRIPE_API_URL: undefined,
    STRIPE_SECRET_KEY__UPWILLING: "sk_test_synthetic_a",
    STRIPE_WEBHOOK_SECRET__UPWILLING: "whsec_a",
  };

  it("a site without its own account never falls back to the other one", () => {
    expect(() => stripeFor("careerboost", env)).toThrow("Paiement momentanément indisponible");
    expect(() => webhookSecretFor("careerboost", env)).toThrow(
      "Paiement momentanément indisponible",
    );
    expect(webhookSecretFor("upwilling", env)).toBe("whsec_a");
  });

  it("talks to the real Stripe unless an address is set", () => {
    expect(stripeFor("upwilling", env).getApiField("host")).toBe("api.stripe.com");
    const simulated = stripeFor("upwilling", { ...env, STRIPE_API_URL: "http://127.0.0.1:3112" });
    expect(simulated.getApiField("host")).toBe("127.0.0.1");
    expect(simulated.getApiField("port")).toBe(3112);
    expect(simulated.getApiField("protocol")).toBe("http");
  });
});
